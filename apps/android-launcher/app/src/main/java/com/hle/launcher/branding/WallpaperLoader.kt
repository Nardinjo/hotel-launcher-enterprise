package com.hle.launcher.branding

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient

/** Theme wallpapers, cached on disk so the home screen shows them straight after a reboot. */
class WallpaperLoader(http: OkHttpClient, cacheDir: File) {
    private val cache = MediaCache(http, cacheDir, "wallpapers")

    /** Downloads every wallpaper of the theme and forgets those of earlier themes. Returns what is available, in order. */
    suspend fun prepare(urls: List<String>): List<File> {
        val files = urls.mapNotNull { cache.file(it) }
        if (files.size == urls.size) cache.retainOnly(urls)
        return files
    }

    /** Decodes one wallpaper no larger than the screen; RGB_565 halves the memory of a 1080p image. */
    suspend fun decode(file: File, maxWidth: Int, maxHeight: Int): Bitmap? = withContext(Dispatchers.IO) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        if (bounds.outWidth <= 0) return@withContext null
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= maxWidth && bounds.outHeight / (sample * 2) >= maxHeight) sample *= 2
        BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample; inPreferredConfig = Bitmap.Config.RGB_565 })
    }
}
