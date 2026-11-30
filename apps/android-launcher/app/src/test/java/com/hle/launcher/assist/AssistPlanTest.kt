package com.hle.launcher.assist

import android.view.KeyEvent
import android.view.View
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AssistPlanTest {
    @Test
    fun `every shared key has a wire name and key code`() {
        val wire = listOf(
            "up", "down", "left", "right", "ok", "back", "home", "menu", "volume_up", "volume_down", "mute",
            "channel_up", "channel_down", "play_pause", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
        )
        assertEquals(wire, AssistKey.entries.map { it.wire })
        assertEquals(KeyEvent.KEYCODE_DPAD_CENTER, AssistKey.fromWire("ok")?.keyCode)
        assertEquals(KeyEvent.KEYCODE_7, AssistKey.fromWire("7")?.keyCode)
        assertNull(AssistKey.fromWire("reboot"))
        assertNull(AssistKey.fromWire(null))
    }

    @Test
    fun `reach depends on the accessibility service and Android version`() {
        assertEquals(AssistReach(Reach.LAUNCHER, Reach.LAUNCHER), AssistPlan.reach(accessibilityConnected = false, sdk = 34))
        assertEquals(AssistReach(Reach.LAUNCHER, Reach.FULL), AssistPlan.reach(accessibilityConnected = true, sdk = 29))
        assertEquals(AssistReach(Reach.FULL, Reach.FULL), AssistPlan.reach(accessibilityConnected = true, sdk = 30))
        // The launcher's adb access shows the whole screen and presses keys in every app.
        assertEquals(AssistReach(Reach.FULL, Reach.FULL), AssistPlan.reach(accessibilityConnected = false, sdk = 26, adbAllowed = true))
        assertEquals(AssistReach(Reach.FULL, Reach.FULL), AssistPlan.reach(accessibilityConnected = true, sdk = 29, adbAllowed = true))
    }

    @Test
    fun `keys go to the launcher when it is in front`() {
        assertEquals(KeyRoute.InApp(KeyEvent.KEYCODE_DPAD_DOWN), AssistPlan.route(AssistKey.DOWN, launcherInFront = true, accessibilityConnected = false))
        assertEquals(KeyRoute.InApp(KeyEvent.KEYCODE_CHANNEL_UP), AssistPlan.route(AssistKey.CHANNEL_UP, launcherInFront = true, accessibilityConnected = true))
        assertEquals(KeyRoute.Volume(KeyEvent.KEYCODE_VOLUME_MUTE), AssistPlan.route(AssistKey.MUTE, launcherInFront = true, accessibilityConnected = false))
        assertEquals(KeyRoute.Home, AssistPlan.route(AssistKey.HOME, launcherInFront = false, accessibilityConnected = false))
    }

    @Test
    fun `other apps need the accessibility service`() {
        assertEquals(KeyRoute.Unavailable(AssistPlan.NO_SERVICE), AssistPlan.route(AssistKey.OK, launcherInFront = false, accessibilityConnected = false))
        assertEquals(KeyRoute.Media(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE), AssistPlan.route(AssistKey.PLAY_PAUSE, launcherInFront = false, accessibilityConnected = false))
        assertEquals(KeyRoute.Volume(KeyEvent.KEYCODE_VOLUME_UP), AssistPlan.route(AssistKey.VOLUME_UP, launcherInFront = false, accessibilityConnected = false))
        assertEquals(KeyRoute.GlobalBack, AssistPlan.route(AssistKey.BACK, launcherInFront = false, accessibilityConnected = true))
        assertEquals(KeyRoute.Click, AssistPlan.route(AssistKey.OK, launcherInFront = false, accessibilityConnected = true))
        assertEquals(KeyRoute.MoveFocus(View.FOCUS_LEFT), AssistPlan.route(AssistKey.LEFT, launcherInFront = false, accessibilityConnected = true))
        assertTrue(AssistPlan.route(AssistKey.DIGIT_5, launcherInFront = false, accessibilityConnected = true) is KeyRoute.Unavailable)
    }

    @Test
    fun `frames are scaled down to 1280 wide`() {
        assertEquals(1280 to 720, AssistPlan.frameSize(1920, 1080))
        assertEquals(1280 to 720, AssistPlan.frameSize(3840, 2160))
        assertEquals(960 to 540, AssistPlan.frameSize(960, 540))
    }

    @Test
    fun `logs keep the newest whole lines`() {
        assertEquals("short", AssistPlan.keepNewest("short", 100))
        val text = "first line\nsecond line\nthird line\n"
        assertEquals("third line\n", AssistPlan.keepNewest(text, 15))
        // A multi-byte character cut in half is skipped rather than garbled.
        val kept = AssistPlan.keepNewest("ééééé\nlast", 6)
        assertEquals("last", kept)
    }

    @Test
    fun `explains why a screenshot did not come`() {
        assertEquals(AssistPlan.SCREENSHOT_OTHER_APP, AssistPlan.screenshotError(launcherInFront = false, fullReach = false))
        assertEquals(AssistPlan.SCREENSHOT_FAILED, AssistPlan.screenshotError(launcherInFront = true, fullReach = false))
        assertEquals(AssistPlan.SCREENSHOT_FAILED, AssistPlan.screenshotError(launcherInFront = false, fullReach = true))
    }

    @Test
    fun `presses keys through adb when allowed, except volume`() {
        assertTrue(AssistPlan.viaAdb(AssistKey.UP, adbAllowed = true))
        assertTrue(AssistPlan.viaAdb(AssistKey.MENU, adbAllowed = true))
        assertTrue(AssistPlan.viaAdb(AssistKey.OK, adbAllowed = true))
        assertFalse(AssistPlan.viaAdb(AssistKey.VOLUME_UP, adbAllowed = true))
        assertFalse(AssistPlan.viaAdb(AssistKey.MUTE, adbAllowed = true))
        assertFalse(AssistPlan.viaAdb(AssistKey.UP, adbAllowed = false))
    }
}
