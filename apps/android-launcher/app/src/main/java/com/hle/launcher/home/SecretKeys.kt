package com.hle.launcher.home

import android.view.KeyEvent

/**
 * Hidden way into the TV's settings for hotel staff once guests no longer see them: press
 * Up, Up, Down, Down, Left, Right, Left, Right on the remote's arrows on the home screen.
 */
class SecretKeys(private val sequence: List<Int> = STAFF_SEQUENCE, private val windowMs: Long = 6_000L) {
    private val pressed = ArrayDeque<Pair<Int, Long>>()

    /** Feed every key press; true when the sequence has just been completed. */
    fun onKey(keyCode: Int, atMillis: Long): Boolean {
        pressed.addLast(keyCode to atMillis)
        while (pressed.size > sequence.size) pressed.removeFirst()
        while (pressed.isNotEmpty() && atMillis - pressed.first().second > windowMs) pressed.removeFirst()
        if (pressed.map { it.first } != sequence) return false
        pressed.clear()
        return true
    }

    companion object {
        val STAFF_SEQUENCE = listOf(
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_DOWN,
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
        )
    }
}
