package com.hle.launcher.branding

import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * Downloads server media into a cache folder. Media URLs are content-addressed by the server, so a
 * cached file never goes stale; a changed image simply has a new name.
 */
class MediaCache(private val http: OkHttpClient, cacheDir: File, folder: String) {
    private val dir = File(cacheDir, folder)

    /** The cached file for `url`, downloading it first if needed; null when it cannot be fetched. */
    suspend fun file(url: String): File? = withContext(Dispatchers.IO) {
        val name = nameOf(url) ?: return@withContext null
        dir.mkdirs()
        val file = File(dir, name)
        if (file.exists()) return@withContext file
        val ok = runCatching {
            http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                if (!response.isSuccessful) return@use false
                val tmp = File(dir, "$name.part")
                response.body?.byteStream()?.use { input -> tmp.outputStream().use { input.copyTo(it) } } ?: return@use false
                tmp.renameTo(file)
            }
        }.getOrDefault(false)
        if (ok) file else null
    }

    /** Deletes cached files that none of `urls` refer to. */
    suspend fun retainOnly(urls: Collection<String>) = withContext(Dispatchers.IO) {
        val keep = urls.mapNotNull(::nameOf).toSet()
        dir.listFiles()?.filter { it.name !in keep }?.forEach { it.delete() }
    }

    companion object {
        private val SAFE_NAME = Regex("^[A-Za-z0-9._-]{1,128}$")

        /** Last path segment when it is a plain file name; null for anything that could escape the folder. */
        fun nameOf(url: String): String? = url.substringBefore('?').substringAfterLast('/').takeIf { SAFE_NAME.matches(it) && it != "." && it != ".." }
    }
}
