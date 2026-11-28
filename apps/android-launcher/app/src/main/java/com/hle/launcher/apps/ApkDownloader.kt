package com.hle.launcher.apps

import android.util.Log
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.DeviceConfig
import java.io.File
import java.io.IOException
import java.security.DigestInputStream
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request

/** Downloads APKs (app releases and launcher builds) with the device's credentials and checks them. */
class ApkDownloader(
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    private val dir: File,
) {
    /**
     * The verified APK of `release`, or null when the server refused it. Throws when the file does
     * not match the release's size and SHA-256, or there is no room for it.
     */
    suspend fun download(release: DeviceConfig.Release): File? = withContext(Dispatchers.IO) {
        val c = credentials.current() ?: return@withContext null
        dir.mkdirs()
        if (dir.usableSpace < release.sizeBytes * 2) throw IOException("Not enough storage for ${release.sizeBytes / 1_048_576} MB")
        val file = File(dir, "${release.id}.apk")
        val part = File(dir, "${release.id}.apk.part")
        val request = Request.Builder()
            .url(c.serverUrl.trimEnd('/') + release.downloadPath)
            .header("Authorization", "Device ${c.deviceId}:${c.secret}")
            .build()
        factory.http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                Log.w(TAG, "APK download failed with HTTP ${response.code}")
                return@withContext null
            }
            val body = response.body ?: return@withContext null
            val digest = MessageDigest.getInstance("SHA-256")
            DigestInputStream(body.byteStream(), digest).use { input -> part.outputStream().use { input.copyTo(it) } }
            val sha = AppPlan.sha256Hex(digest.digest())
            if (part.length() != release.sizeBytes || !sha.equals(release.sha256, ignoreCase = true)) {
                part.delete()
                throw IOException("The downloaded file does not match the release checksum")
            }
        }
        if (!part.renameTo(file)) throw IOException("Could not store the downloaded APK")
        file
    }

    /** Deletes downloads left over, e.g. after an install was interrupted. */
    suspend fun clear(): Unit = withContext(Dispatchers.IO) {
        dir.listFiles()?.forEach { it.delete() }
    }

    private companion object {
        const val TAG = "ApkDownloader"
    }
}
