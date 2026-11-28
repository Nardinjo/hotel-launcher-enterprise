package com.hle.launcher.iptv

import android.util.Log
import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.ChannelList
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.Guide
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import retrofit2.HttpException

/**
 * The hotel's live TV channels and programme guide, cached so live TV starts at once after a
 * reboot. The channel list is small and lives in Room; the guide can be a few megabytes, more than
 * a Room row holds, so it is kept as a file.
 */
class IptvRepository(
    private val dao: ConfigDao,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    filesDir: File,
) {
    private val mutex = Mutex()
    private val guideFile = File(File(filesDir, "iptv"), "guide.json")
    private val guideState = MutableStateFlow<Guide?>(null)
    private var guideLoaded = false

    val channels: Flow<ChannelList?> = dao.observe(KEY_CHANNELS).map { raw ->
        raw?.let { runCatching { factory.json.decodeFromString(ChannelList.serializer(), it) }.getOrNull() }
    }

    /** The cached guide; call [loadGuide] once to read it from disk. */
    val guide: StateFlow<Guide?> = guideState.asStateFlow()

    suspend fun loadGuide() = mutex.withLock {
        if (guideLoaded) return@withLock
        guideState.value = withContext(Dispatchers.IO) {
            runCatching { factory.json.decodeFromString(Guide.serializer(), guideFile.readText()) }.getOrNull()
        }
        guideLoaded = true
    }

    suspend fun lastChannelId(): String? = dao.get(KEY_LAST_CHANNEL)
    suspend fun rememberChannel(id: String) = dao.put(ConfigEntry(KEY_LAST_CHANNEL, id, System.currentTimeMillis()))

    /** Brings the cache in line with the configuration: downloads what changed, clears it when the hotel has no live TV. */
    suspend fun sync(iptv: DeviceConfig.Iptv?, forceGuide: Boolean = false): Unit = mutex.withLock {
        val cached = dao.get(KEY_CHANNELS)?.let { runCatching { factory.json.decodeFromString(ChannelList.serializer(), it) }.getOrNull() }
        val plan = SyncPlan.of(iptv, cached, dao.get(KEY_GUIDE_IMPORTED), dao.get(KEY_GUIDE_FETCHED)?.toLongOrNull() ?: 0L, System.currentTimeMillis())
        if (plan.clear) {
            dao.delete(KEY_CHANNELS)
            dao.delete(KEY_GUIDE_IMPORTED)
            dao.delete(KEY_GUIDE_FETCHED)
            withContext(Dispatchers.IO) { guideFile.delete() }
            guideState.value = null
            return@withLock
        }
        if (iptv == null) return@withLock
        val c = credentials.current() ?: return@withLock
        val api = factory.platformApi(c.serverUrl)
        val auth = "Device ${c.deviceId}:${c.secret}"
        val now = System.currentTimeMillis()
        if (plan.channels) {
            request("channels") { api.deviceChannels(auth) }?.let {
                dao.put(ConfigEntry(KEY_CHANNELS, factory.json.encodeToString(ChannelList.serializer(), it), now))
            }
        }
        if (plan.guide || forceGuide) {
            request("guide") { api.deviceGuide(auth, GUIDE_HOURS) }?.let { fresh ->
                withContext(Dispatchers.IO) {
                    guideFile.parentFile?.mkdirs()
                    val tmp = File(guideFile.parentFile, "guide.json.part")
                    tmp.writeText(factory.json.encodeToString(Guide.serializer(), fresh))
                    tmp.renameTo(guideFile)
                }
                guideState.value = fresh
                guideLoaded = true
                if (iptv.guideUpdatedAt != null) dao.put(ConfigEntry(KEY_GUIDE_IMPORTED, iptv.guideUpdatedAt, now)) else dao.delete(KEY_GUIDE_IMPORTED)
                dao.put(ConfigEntry(KEY_GUIDE_FETCHED, now.toString(), now))
            }
        }
    }

    private suspend fun <T> request(what: String, call: suspend () -> T): T? = try {
        call()
    } catch (e: CancellationException) {
        throw e
    } catch (e: HttpException) {
        Log.w(TAG, "Live TV $what request failed with HTTP ${e.code()}")
        null
    } catch (e: IOException) {
        Log.w(TAG, "Live TV $what request failed: ${e.message}")
        null
    } catch (e: SerializationException) {
        Log.w(TAG, "Unexpected live TV $what response", e)
        null
    }

    private companion object {
        const val TAG = "LiveTv"
        const val KEY_CHANNELS = "iptv.channels"
        const val KEY_LAST_CHANNEL = "iptv.last_channel"
        const val KEY_GUIDE_IMPORTED = "iptv.guide_imported_at"
        const val KEY_GUIDE_FETCHED = "iptv.guide_fetched_at"
        /** A day of guide; the TV refreshes it hourly while on. */
        const val GUIDE_HOURS = 24
    }
}
