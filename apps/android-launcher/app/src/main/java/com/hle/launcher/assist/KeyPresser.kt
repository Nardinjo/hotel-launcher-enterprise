package com.hle.launcher.assist

import android.content.Context
import android.media.AudioManager
import android.os.SystemClock
import android.view.KeyEvent
import com.hle.launcher.commands.DeviceControls

/** Carries out a key press staff made on the virtual remote. Runs on the main thread. */
class KeyPresser(context: Context, private val tracker: ActivityTracker, private val controls: DeviceControls) {
    private val audio = context.applicationContext.getSystemService(AudioManager::class.java)

    /** Returns null when the key was pressed, otherwise why it could not be. */
    fun press(key: AssistKey): String? {
        val service = AssistAccessibilityService.current
        val front = tracker.front
        return when (val route = AssistPlan.route(key, front != null, service != null)) {
            is KeyRoute.InApp -> {
                val activity = front ?: return "The hotel's screen is no longer in front"
                val now = SystemClock.uptimeMillis()
                activity.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, route.keyCode, 0))
                activity.dispatchKeyEvent(KeyEvent(now, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, route.keyCode, 0))
                null
            }
            is KeyRoute.Volume -> {
                val direction = when (route.keyCode) {
                    KeyEvent.KEYCODE_VOLUME_UP -> AudioManager.ADJUST_RAISE
                    KeyEvent.KEYCODE_VOLUME_DOWN -> AudioManager.ADJUST_LOWER
                    else -> AudioManager.ADJUST_TOGGLE_MUTE
                }
                if (audio.isVolumeFixed) "This TV's volume cannot be changed by apps"
                else {
                    audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI)
                    null
                }
            }
            is KeyRoute.Media -> {
                audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, route.keyCode))
                audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, route.keyCode))
                null
            }
            KeyRoute.Home -> {
                controls.goHome()
                null
            }
            KeyRoute.GlobalBack -> if (service?.back() == true) null else "The TV did not go back"
            KeyRoute.Click -> if (service?.click() == true) null else "Nothing is selected on the screen"
            is KeyRoute.MoveFocus -> if (service?.moveFocus(route.direction) == true) null else "Nothing to move to in that direction"
            is KeyRoute.Unavailable -> route.reason
        }
    }
}
