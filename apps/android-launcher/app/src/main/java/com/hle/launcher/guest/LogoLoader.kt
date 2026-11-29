package com.hle.launcher.guest

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.hle.launcher.branding.MediaCache
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient

/** Hotel logos, cached on disk; only the current logo is kept. */
class LogoLoader(http: OkHttpClient, cacheDir: File) {
    private val cache = MediaCache(http, cacheDir, "logos")

    suspend fun load(url: String): Bitmap? {
        val file = cache.file(url) ?: return null
        cache.retainOnly(listOf(url))
        return withContext(Dispatchers.IO) { BitmapFactory.decodeFile(file.path) }
    }
}
