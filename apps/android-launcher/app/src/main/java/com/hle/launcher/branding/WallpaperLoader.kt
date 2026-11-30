package com.hle.launcher.branding

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.Rect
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

    /**
     * Decodes one photo for a [width]×[height] area (the screen, or a card) so that it shows
     * whole: never cropped or zoomed. A photo of another shape sits in the middle over a soft blur
     * of itself (PhotoFit). The result has the area's shape, so any image view shows it as it is.
     */
    suspend fun decode(file: File, width: Int, height: Int): Bitmap? = withContext(Dispatchers.IO) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        if (bounds.outWidth <= 0 || width <= 0 || height <= 0) return@withContext null
        val (canvasW, canvasH) = PhotoFit.canvasSize(width, height)
        val fit = PhotoFit.contain(bounds.outWidth, bounds.outHeight, canvasW, canvasH)
        // Decode no larger than needed for the photo's place on screen.
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= fit.width && bounds.outHeight / (sample * 2) >= fit.height) sample *= 2
        val photo = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample; inPreferredConfig = Bitmap.Config.RGB_565 })
            ?: return@withContext null
        if (PhotoFit.sameShape(photo.width, photo.height, canvasW, canvasH)) return@withContext photo
        runCatching { compose(photo, canvasW, canvasH) }.getOrElse { photo }.also { if (it !== photo) photo.recycle() }
    }

    private fun compose(photo: Bitmap, width: Int, height: Int): Bitmap {
        val out = Bitmap.createBitmap(width, height, Bitmap.Config.RGB_565)
        val canvas = Canvas(out)
        val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG)

        // Behind: the photo filling the area, blurred and darkened.
        val crop = PhotoFit.coverCrop(photo.width, photo.height, width, height)
        val thumbW = (width / PhotoFit.BACKDROP_DIVISOR).coerceAtLeast(8)
        val thumbH = (height / PhotoFit.BACKDROP_DIVISOR).coerceAtLeast(8)
        val thumb = Bitmap.createBitmap(thumbW, thumbH, Bitmap.Config.ARGB_8888)
        Canvas(thumb).drawBitmap(photo, Rect(crop.left, crop.top, crop.right, crop.bottom), Rect(0, 0, thumbW, thumbH), paint)
        val pixels = IntArray(thumbW * thumbH)
        thumb.getPixels(pixels, 0, thumbW, 0, 0, thumbW, thumbH)
        PhotoFit.blur(pixels, thumbW, thumbH, PhotoFit.BACKDROP_RADIUS)
        thumb.setPixels(pixels, 0, thumbW, 0, 0, thumbW, thumbH)
        val dim = PhotoFit.BACKDROP_BRIGHTNESS / 255f
        val backdrop = Paint(paint).apply {
            colorFilter = ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(0.85f); postConcat(ColorMatrix().apply { setScale(dim, dim, dim, 1f) }) })
        }
        canvas.drawBitmap(thumb, null, Rect(0, 0, width, height), backdrop)
        thumb.recycle()

        // In front: the whole photo.
        val fit = PhotoFit.contain(photo.width, photo.height, width, height)
        canvas.drawBitmap(photo, null, Rect(fit.left, fit.top, fit.right, fit.bottom), paint)
        return out
    }
}
