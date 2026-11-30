package com.hle.launcher.assist

import android.view.KeyEvent
import android.view.View

/** A remote key staff can press; `wire` matches ASSIST_KEYS in the shared package. */
enum class AssistKey(val wire: String, val keyCode: Int) {
    UP("up", KeyEvent.KEYCODE_DPAD_UP),
    DOWN("down", KeyEvent.KEYCODE_DPAD_DOWN),
    LEFT("left", KeyEvent.KEYCODE_DPAD_LEFT),
    RIGHT("right", KeyEvent.KEYCODE_DPAD_RIGHT),
    OK("ok", KeyEvent.KEYCODE_DPAD_CENTER),
    BACK("back", KeyEvent.KEYCODE_BACK),
    HOME("home", KeyEvent.KEYCODE_HOME),
    MENU("menu", KeyEvent.KEYCODE_MENU),
    VOLUME_UP("volume_up", KeyEvent.KEYCODE_VOLUME_UP),
    VOLUME_DOWN("volume_down", KeyEvent.KEYCODE_VOLUME_DOWN),
    MUTE("mute", KeyEvent.KEYCODE_VOLUME_MUTE),
    CHANNEL_UP("channel_up", KeyEvent.KEYCODE_CHANNEL_UP),
    CHANNEL_DOWN("channel_down", KeyEvent.KEYCODE_CHANNEL_DOWN),
    PLAY_PAUSE("play_pause", KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE),
    DIGIT_0("0", KeyEvent.KEYCODE_0),
    DIGIT_1("1", KeyEvent.KEYCODE_1),
    DIGIT_2("2", KeyEvent.KEYCODE_2),
    DIGIT_3("3", KeyEvent.KEYCODE_3),
    DIGIT_4("4", KeyEvent.KEYCODE_4),
    DIGIT_5("5", KeyEvent.KEYCODE_5),
    DIGIT_6("6", KeyEvent.KEYCODE_6),
    DIGIT_7("7", KeyEvent.KEYCODE_7),
    DIGIT_8("8", KeyEvent.KEYCODE_8),
    DIGIT_9("9", KeyEvent.KEYCODE_9),
    ;

    companion object {
        fun fromWire(value: String?): AssistKey? = entries.firstOrNull { it.wire == value }
    }
}

/** How far assistance reaches on this TV; `wire` matches AssistReach in the shared package. */
enum class Reach(val wire: String) { FULL("full"), LAUNCHER("launcher"), NONE("none") }

data class AssistReach(val screen: Reach, val keys: Reach)

/** How a key press is carried out. */
sealed interface KeyRoute {
    /** Sent to the launcher's own window, which is in front. */
    data class InApp(val keyCode: Int) : KeyRoute
    data class Volume(val keyCode: Int) : KeyRoute
    /** A media key for whatever app is playing. */
    data class Media(val keyCode: Int) : KeyRoute
    data object Home : KeyRoute
    data object GlobalBack : KeyRoute
    /** Moves the focus in another app, as a View.FOCUS_* direction. */
    data class MoveFocus(val direction: Int) : KeyRoute
    data object Click : KeyRoute
    data class Unavailable(val reason: String) : KeyRoute
}

object AssistPlan {
    const val MAX_FRAME_WIDTH = 1280
    const val FRAME_INTERVAL_MS = 1_000L
    const val JPEG_QUALITY = 60
    const val JPEG_FALLBACK_QUALITY = 35
    /** Matches ASSIST_FRAME_MAX_BYTES and ASSIST_LOG_MAX_BYTES in the shared package. */
    const val FRAME_MAX_BYTES = 600 * 1024
    const val LOG_MAX_BYTES = 512 * 1024
    const val LOG_LINES = 5_000
    private const val SCREENSHOT_SDK = 30

    /**
     * Without the assistance accessibility service the launcher can only show and drive its own
     * screens. With it, keys reach other apps, and on Android 11+ the whole screen is visible.
     * The launcher's own adb access ("Allow self-updates") also shows the whole screen and presses
     * keys in every app.
     */
    fun reach(accessibilityConnected: Boolean, sdk: Int, adbAllowed: Boolean = false): AssistReach = AssistReach(
        screen = if ((accessibilityConnected && sdk >= SCREENSHOT_SDK) || adbAllowed) Reach.FULL else Reach.LAUNCHER,
        keys = if (accessibilityConnected || adbAllowed) Reach.FULL else Reach.LAUNCHER,
    )

    /**
     * Whether a key goes through the launcher's adb access, as a real remote press that works in
     * every app (arrows, OK, menu, back...). Volume stays with Android's audio controls.
     */
    fun viaAdb(key: AssistKey, adbAllowed: Boolean): Boolean =
        adbAllowed && key != AssistKey.VOLUME_UP && key != AssistKey.VOLUME_DOWN && key != AssistKey.MUTE

    fun route(key: AssistKey, launcherInFront: Boolean, accessibilityConnected: Boolean): KeyRoute = when {
        key == AssistKey.VOLUME_UP || key == AssistKey.VOLUME_DOWN || key == AssistKey.MUTE -> KeyRoute.Volume(key.keyCode)
        key == AssistKey.HOME -> KeyRoute.Home
        launcherInFront -> KeyRoute.InApp(key.keyCode)
        key == AssistKey.PLAY_PAUSE -> KeyRoute.Media(key.keyCode)
        !accessibilityConnected -> KeyRoute.Unavailable(NO_SERVICE)
        key == AssistKey.BACK -> KeyRoute.GlobalBack
        key == AssistKey.OK -> KeyRoute.Click
        key == AssistKey.UP -> KeyRoute.MoveFocus(View.FOCUS_UP)
        key == AssistKey.DOWN -> KeyRoute.MoveFocus(View.FOCUS_DOWN)
        key == AssistKey.LEFT -> KeyRoute.MoveFocus(View.FOCUS_LEFT)
        key == AssistKey.RIGHT -> KeyRoute.MoveFocus(View.FOCUS_RIGHT)
        else -> KeyRoute.Unavailable("This key only works on the hotel's own screens")
    }

    /** Scales a frame down to at most [maxWidth] wide, keeping its shape. */
    fun frameSize(width: Int, height: Int, maxWidth: Int = MAX_FRAME_WIDTH): Pair<Int, Int> {
        if (width <= maxWidth || width <= 0) return width to height
        val scaledHeight = (height.toLong() * maxWidth / width).toInt().coerceAtLeast(1)
        return maxWidth to scaledHeight
    }

    /** Keeps the newest whole lines of [text] that fit in [maxBytes] of UTF-8. */
    fun keepNewest(text: String, maxBytes: Int = LOG_MAX_BYTES): String {
        val bytes = text.toByteArray(Charsets.UTF_8)
        if (bytes.size <= maxBytes) return text
        var start = bytes.size - maxBytes
        // Skip UTF-8 continuation bytes, then the rest of a partial line.
        while (start < bytes.size && (bytes[start].toInt() and 0xC0) == 0x80) start++
        val tail = String(bytes, start, bytes.size - start, Charsets.UTF_8)
        val newline = tail.indexOf('\n')
        return if (newline in 0 until tail.length - 1) tail.substring(newline + 1) else tail
    }

    const val SCREENSHOT_OTHER_APP =
        "Another app is on the screen, and this TV only lets Hotel Launcher take pictures of its own screens. " +
            "Press Allow self-updates for this TV (Commands tab) or turn on the Hotel Launcher assistance service to see every app."
    const val SCREENSHOT_FAILED = "The TV could not take a picture of its screen. Try again in a moment."

    /** Why no screenshot came, as staff read it. */
    fun screenshotError(launcherInFront: Boolean, fullReach: Boolean): String =
        if (!launcherInFront && !fullReach) SCREENSHOT_OTHER_APP else SCREENSHOT_FAILED

    const val NO_SERVICE = "Turn on the Hotel Launcher assistance service on this TV to use the remote outside the hotel's screens"
}
