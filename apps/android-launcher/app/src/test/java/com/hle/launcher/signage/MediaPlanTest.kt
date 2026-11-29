package com.hle.launcher.signage

import com.hle.launcher.network.DeviceConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaPlanTest {
    private val sha = "a".repeat(64)
    private fun item(kind: String = "image", url: String = "/media/library/abc.jpg", seconds: Double = 8.0) =
        DeviceConfig.MediaItem("asset", kind, url, sha, 100, seconds)

    private fun schedule(
        id: String = "s",
        placement: String = MediaPlan.SIGNAGE,
        days: List<Int> = listOf(0, 1, 2, 3, 4, 5, 6),
        start: String = "00:00",
        end: String = "00:00",
        startDate: String? = null,
        endDate: String? = null,
        priority: Int = 0,
        idle: Int = 5,
        items: List<DeviceConfig.MediaItem> = listOf(item()),
    ) = DeviceConfig.MediaSchedule(id, placement, startDate, endDate, days, start, end, idle, priority, items)

    private fun at(date: String, day: Int, hhmm: String) = LocalClock(date, day, MediaPlan.minuteOfDay(hhmm))

    @Test
    fun `windows past midnight belong to the day they start`() {
        val friday = schedule(days = listOf(5), start = "22:00", end = "02:00")
        assertTrue(MediaPlan.inWindow(friday, at("2026-11-27", 5, "23:30")))
        assertTrue(MediaPlan.inWindow(friday, at("2026-11-28", 6, "01:59")))
        assertFalse(MediaPlan.inWindow(friday, at("2026-11-28", 6, "02:00")))
        assertFalse(MediaPlan.inWindow(friday, at("2026-11-27", 5, "01:00")))
        // Across a month boundary: Saturday 31 October 23:00 to Sunday 1 November 01:00.
        val saturday = schedule(days = listOf(6), start = "23:00", end = "01:00", endDate = "2026-10-31")
        assertTrue(MediaPlan.inWindow(saturday, at("2026-11-01", 0, "00:30")))
    }

    @Test
    fun `dates and all-day windows`() {
        val dated = schedule(days = listOf(1, 2), start = "08:00", end = "08:00", startDate = "2026-12-01", endDate = "2026-12-08")
        assertTrue(MediaPlan.inWindow(dated, at("2026-12-01", 2, "03:00")))
        assertFalse(MediaPlan.inWindow(dated, at("2026-12-09", 3, "03:00")))
        assertFalse(MediaPlan.inWindow(dated, at("2026-11-30", 1, "12:00")))
        val office = schedule(start = "09:00", end = "17:30")
        assertTrue(MediaPlan.inWindow(office, at("2026-12-02", 3, "17:29")))
        assertFalse(MediaPlan.inWindow(office, at("2026-12-02", 3, "17:30")))
    }

    @Test
    fun `picks the highest priority, then the newest, and skips empty playlists`() {
        val now = at("2026-11-28", 6, "12:00")
        val list = listOf(
            schedule(id = "a"),
            schedule(id = "b", priority = 5, startDate = "2026-01-01"),
            schedule(id = "c", priority = 5, startDate = "2026-06-01"),
            schedule(id = "d", priority = 9, items = emptyList()),
            schedule(id = "e", priority = 9, placement = MediaPlan.SCREENSAVER),
        )
        assertEquals("c", MediaPlan.active(list, MediaPlan.SIGNAGE, now)?.id)
        assertEquals("e", MediaPlan.active(list, MediaPlan.SCREENSAVER, now)?.id)
        assertNull(MediaPlan.active(emptyList(), MediaPlan.SIGNAGE, now))
    }

    @Test
    fun `reads the hotel clock`() {
        // 2026-11-28T22:30Z is Sunday 00:30 in Tripoli (UTC+2).
        assertEquals(LocalClock("2026-11-29", 0, 30), MediaPlan.clock("Africa/Tripoli", 1_795_905_000_000L))
    }

    @Test
    fun `screensaver waits for the idle time`() {
        val saver = schedule(placement = MediaPlan.SCREENSAVER, idle = 5)
        assertFalse(MediaPlan.screensaverDue(saver, 4 * 60_000L))
        assertTrue(MediaPlan.screensaverDue(saver, 5 * 60_000L))
        assertFalse(MediaPlan.screensaverDue(null, 60 * 60_000L))
    }

    @Test
    fun `slides and file names`() {
        assertEquals(8_000L, MediaPlan.slideMillis(item(seconds = 8.0)))
        assertNull(MediaPlan.slideMillis(item(kind = "video", seconds = 2.5)))
        assertEquals("$sha.jpg", MediaPlan.fileName(item()))
        assertEquals("$sha.mp4", MediaPlan.fileName(item(url = "/media/library/x.MP4")))
        assertNull(MediaPlan.fileName(item(url = "/media/library/x.exe")))
        assertNull(MediaPlan.fileName(DeviceConfig.MediaItem("a", "image", "/media/library/x.jpg", "../../etc", 1, 1.0)))
    }
}
