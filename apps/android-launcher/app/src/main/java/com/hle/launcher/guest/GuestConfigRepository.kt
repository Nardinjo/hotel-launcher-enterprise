package com.hle.launcher.guest

import android.util.Log
import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.DeviceConfig
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException
import retrofit2.HttpException

/**
 * Guest configuration from the server, cached in Room so the home screen renders immediately after
 * a reboot, even before the network is up.
 */
class GuestConfigRepository(
    private val dao: ConfigDao,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
) {
    private val mutex = Mutex()

    val config: Flow<DeviceConfig?> = dao.observe(KEY).map { raw ->
        raw?.let { runCatching { factory.json.decodeFromString(DeviceConfig.serializer(), it) }.getOrNull() }
    }

    /** Fetches the latest configuration. Returns false when it could not be loaded; the cache is kept. */
    suspend fun refresh(): Boolean = mutex.withLock {
        val c = credentials.current() ?: return@withLock false
        try {
            val fresh = factory.platformApi(c.serverUrl).deviceConfig("Device ${c.deviceId}:${c.secret}")
            dao.put(ConfigEntry(KEY, factory.json.encodeToString(DeviceConfig.serializer(), fresh), System.currentTimeMillis()))
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: HttpException) {
            Log.w(TAG, "Config request failed with HTTP ${e.code()}")
            false
        } catch (e: IOException) {
            Log.w(TAG, "Config request failed: ${e.message}")
            false
        } catch (e: SerializationException) {
            Log.w(TAG, "Unexpected config response", e)
            false
        }
    }

    suspend fun clear() = dao.delete(KEY)

    private companion object {
        const val TAG = "GuestConfig"
        const val KEY = "guest.config"
    }
}
