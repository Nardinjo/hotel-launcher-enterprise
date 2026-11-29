package com.hle.launcher.guest

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * Downloads hotel logos into the app cache. Logo URLs are content-addressed by the server, so a
 * cached file never goes stale and a new logo simply has a new name.
 */
class LogoLoader(private val http: OkHttpClient, private val cacheDir: File) {
    suspend fun load(url: String): Bitmap? = withContext(Dispatchers.IO) {
        val name = url.substringAfterLast('/').takeIf { Regex("^[A-Za-z0-9._-]{1,128}$").matches(it) } ?: return@withContext null
        val dir = File(cacheDir, "logos").apply { mkdirs() }
        val file = File(dir, name)
        if (!file.exists()) {
            val ok = runCatching {
                http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                    if (!response.isSuccessful) return@use false
                    val tmp = File(dir, "$name.part")
                    response.body?.byteStream()?.use { input -> tmp.outputStream().use { input.copyTo(it) } } ?: return@use false
                    tmp.renameTo(file)
                }
            }.getOrDefault(false)
            if (!ok) return@withContext null
            dir.listFiles()?.filter { it.name != name }?.forEach { it.delete() }
        }
        BitmapFactory.decodeFile(file.path)
    }
}
