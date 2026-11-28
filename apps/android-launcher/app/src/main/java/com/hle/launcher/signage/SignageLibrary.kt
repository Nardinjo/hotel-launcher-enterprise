package com.hle.launcher.signage

import android.util.Log
import com.hle.launcher.apps.AppPlan
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.DeviceConfig
import java.io.File
import java.io.IOException
import java.security.DigestInputStream
import java.security.MessageDigest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/** The schedules this TV can play right now, with only the items whose files are on the TV. */
data class SignageSet(val timeZone: String, val schedules: List<DeviceConfig.MediaSchedule>)

/**
 * Keeps the hotel's signage files on the TV. Files are kept in app storage (not the cache, which
 * Android may clear), checked against their SHA-256, and removed when no schedule uses them, so
 * signage keeps playing when the network is down.
 */
class SignageLibrary(
    private val scope: CoroutineScope,
    private val credentials: CredentialStore,
    private val config: Flow<DeviceConfig?>,
    private val http: OkHttpClient,
    private val dir: File,
) {
    private val _ready = MutableStateFlow<SignageSet?>(null)
    val ready: StateFlow<SignageSet?> = _ready.asStateFlow()

    fun start() {
        scope.launch {
            combine(credentials.credentials, config) { c, cfg -> c?.serverUrl to cfg?.let { (it.hotel?.timezone ?: "UTC") to it.media } }
                .distinctUntilChanged()
                .collectLatest { (server, media) ->
                    if (server == null || media == null) {
                        _ready.value = null
                        return@collectLatest
                    }
                    sync(server, media.first, media.second)
                }
        }
    }

    fun file(item: DeviceConfig.MediaItem): File? = MediaPlan.fileName(item)?.let { File(dir, it) }

    private suspend fun sync(server: String, timeZone: String, schedules: List<DeviceConfig.MediaSchedule>) {
        // Play what is already here at once, then fill in the rest.
        publish(timeZone, schedules)
        val wanted = schedules.flatMap { it.items }.distinctBy { it.sha256 }
        withContext(Dispatchers.IO) {
            dir.mkdirs()
            val keep = wanted.mapNotNull(MediaPlan::fileName).toSet()
            dir.listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
        }
        for (item in wanted) {
            val target = file(item) ?: continue
            if (target.exists()) continue
            try {
                download(server, item, target)
                publish(timeZone, schedules)
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                Log.w(TAG, "Could not download ${item.url}: ${e.message}")
            }
        }
    }

    private fun publish(timeZone: String, schedules: List<DeviceConfig.MediaSchedule>) {
        val present = schedules.map { s -> s.copy(items = s.items.filter { file(it)?.exists() == true }) }.filter { it.items.isNotEmpty() }
        _ready.value = SignageSet(timeZone, present)
    }

    private suspend fun download(server: String, item: DeviceConfig.MediaItem, target: File) = withContext(Dispatchers.IO) {
        if (dir.usableSpace < item.sizeBytes * 2) throw IOException("Not enough storage for ${item.sizeBytes / 1_048_576} MB")
        val part = File(dir, "${target.name}.part")
        val url = if (item.url.startsWith("http")) item.url else server.trimEnd('/') + item.url
        http.newCall(Request.Builder().url(url).build()).execute().use { response ->
            if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
            val body = response.body ?: throw IOException("Empty response")
            val digest = MessageDigest.getInstance("SHA-256")
            DigestInputStream(body.byteStream(), digest).use { input -> part.outputStream().use { input.copyTo(it) } }
            if (part.length() != item.sizeBytes || !AppPlan.sha256Hex(digest.digest()).equals(item.sha256, ignoreCase = true)) {
                part.delete()
                throw IOException("The file does not match its checksum")
            }
        }
        if (!part.renameTo(target)) throw IOException("Could not store ${target.name}")
    }

    private companion object {
        const val TAG = "SignageLibrary"
    }
}
