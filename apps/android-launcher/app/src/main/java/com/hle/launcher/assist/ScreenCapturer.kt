package com.hle.launcher.assist

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import com.hle.launcher.apps.LocalAdb
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

class Frame(val jpeg: ByteArray, val width: Int, val height: Int)

/**
 * Captures what the guest sees as a JPEG: the whole screen through the accessibility service on
 * Android 11+, the launcher's own screen when it is in front, otherwise the whole screen through
 * the launcher's adb access to the TV when it was allowed ("Allow self-updates").
 */
class ScreenCapturer(private val tracker: ActivityTracker, private val adb: LocalAdb) {
    private val main = Handler(Looper.getMainLooper())

    suspend fun capture(): Frame? {
        val bitmap = grab() ?: return null
        return withContext(Dispatchers.Default) { encode(bitmap) }
    }

    private suspend fun grab(): Bitmap? {
        val service = AssistAccessibilityService.current
        if (service != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val full = suspendCancellableCoroutine { cont -> service.screenshot { cont.resume(it) } }
            if (full != null) return full
        }
        withContext(Dispatchers.Main) { tracker.front?.let { grabActivity(it) } }?.let { return it }
        return adb.screencap()?.let { png -> withContext(Dispatchers.Default) { BitmapFactory.decodeByteArray(png, 0, png.size) } }
    }

    /** Runs on the main thread. */
    private suspend fun grabActivity(activity: Activity): Bitmap? {
        val window = activity.window ?: return null
        val view = window.decorView
        if (view.width <= 0 || view.height <= 0) return null
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // PixelCopy includes hardware-rendered content such as the live TV picture.
            val ok = suspendCancellableCoroutine { cont ->
                PixelCopy.request(window, bitmap, { result -> cont.resume(result == PixelCopy.SUCCESS) }, main)
            }
            if (ok) return bitmap
        }
        return runCatching { view.draw(Canvas(bitmap)) }.map { bitmap }.getOrNull()
    }

    private fun encode(source: Bitmap): Frame? {
        val (width, height) = AssistPlan.frameSize(source.width, source.height)
        val scaled = if (width == source.width) source else Bitmap.createScaledBitmap(source, width, height, true)
        try {
            for (quality in intArrayOf(AssistPlan.JPEG_QUALITY, AssistPlan.JPEG_FALLBACK_QUALITY)) {
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
                if (out.size() <= AssistPlan.FRAME_MAX_BYTES) return Frame(out.toByteArray(), width, height)
            }
            return null
        } finally {
            if (scaled !== source) scaled.recycle()
            source.recycle()
        }
    }
}
