package com.hle.launcher.assist

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityService.ScreenshotResult
import android.accessibilityservice.AccessibilityService.TakeScreenshotCallback
import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.os.Build
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.annotation.RequiresApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Optional accessibility service that lets remote assistance reach beyond the launcher's own
 * screens: it captures the whole screen (Android 11+), moves the focus and presses OK and Back in
 * other apps, and shows the "staff is helping" notice over them. Hotels turn it on during
 * provisioning (see docs/tv-provisioning.md). It does nothing unless a session is active.
 */
class AssistAccessibilityService : AccessibilityService() {
    private var notice: View? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        current = this
        _connected.value = true
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            event.packageName?.toString()?.let { foregroundPackage = it }
        }
    }

    override fun onInterrupt() = Unit

    override fun onUnbind(intent: Intent?): Boolean {
        disconnect()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        disconnect()
        super.onDestroy()
    }

    private fun disconnect() {
        hideNotice()
        if (current === this) current = null
        _connected.value = false
    }

    @RequiresApi(Build.VERSION_CODES.R)
    fun screenshot(onResult: (Bitmap?) -> Unit) {
        takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : TakeScreenshotCallback {
            override fun onSuccess(result: ScreenshotResult) {
                val buffer = result.hardwareBuffer
                val bitmap = try {
                    Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)?.let { hardware ->
                        hardware.copy(Bitmap.Config.ARGB_8888, false).also { hardware.recycle() }
                    }
                } finally {
                    buffer.close()
                }
                onResult(bitmap)
            }

            override fun onFailure(errorCode: Int) = onResult(null)
        })
    }

    fun back(): Boolean = performGlobalAction(GLOBAL_ACTION_BACK)

    fun moveFocus(direction: Int): Boolean {
        val focused = focusedNode() ?: return false
        val target = focused.focusSearch(direction) ?: return false
        return target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
    }

    fun click(): Boolean = focusedNode()?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true

    private fun focusedNode(): AccessibilityNodeInfo? {
        val root = rootInActiveWindow ?: return null
        return root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: root.findFocus(AccessibilityNodeInfo.FOCUS_ACCESSIBILITY)
    }

    /** Shows the notice over every app; it cannot be focused or touched. */
    fun showNotice(text: String) {
        val existing = notice
        if (existing != null) {
            AssistNotice.bind(existing, text)
            return
        }
        val view = AssistNotice.create(this, text)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT,
        ).apply { gravity = Gravity.TOP or Gravity.END }
        runCatching { getSystemService(WindowManager::class.java).addView(view, params) }.onSuccess { notice = view }
    }

    fun hideNotice() {
        val view = notice ?: return
        notice = null
        runCatching { getSystemService(WindowManager::class.java).removeView(view) }
    }

    companion object {
        /** The running service; set only while the system has it bound. */
        @SuppressLint("StaticFieldLeak")
        @Volatile
        var current: AssistAccessibilityService? = null
            private set

        @Volatile
        var foregroundPackage: String? = null
            private set

        private val _connected = MutableStateFlow(false)
        val connected: StateFlow<Boolean> = _connected.asStateFlow()
    }
}
