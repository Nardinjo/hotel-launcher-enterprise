package com.hle.launcher.alarm

import com.hle.launcher.network.DeviceConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AlarmPlanTest {
    private val zone = "Europe/Tirane"
    private fun alarm(date: String = "2026-11-30", time: String = "06:45", daily: Boolean = false) =
        DeviceConfig.WakeUpAlarm(id = "a1", time = time, date = date, repeatDaily = daily)

    @Test
    fun ringsAtTheHotelsLocalTime() {
        // 06:45 in Tirana on 30 Nov 2026 (UTC+1) is 05:45 UTC.
        assertEquals(1_796_017_500_000L, AlarmPlan.ringAt("2026-11-30", "06:45", zone))
        assertEquals("2026-12-01", AlarmPlan.addDays("2026-11-30", 1))
        assertEquals("2027-01-01", AlarmPlan.addDays("2026-12-31", 1))
    }

    @Test
    fun ringsOnceAndSkipsWhatThisTvAlreadyRang() {
        val at = AlarmPlan.ringAt("2026-11-30", "06:45", zone)
        assertEquals(AlarmPlan.Ring(at, "2026-11-30"), AlarmPlan.nextRing(alarm(), zone, at - 3_600_000L, null))
        // Switched on five minutes late: still rings.
        assertEquals(at, AlarmPlan.nextRing(alarm(), zone, at + 5 * 60_000L, null)?.atMillis)
        // An hour late: a one-time alarm is over.
        assertNull(AlarmPlan.nextRing(alarm(), zone, at + 3_600_000L, null))
        assertNull(AlarmPlan.nextRing(alarm(), zone, at - 60_000L, AlarmPlan.ringKey("a1", "2026-11-30")))
    }

    @Test
    fun movesADailyAlarmOn() {
        val at = AlarmPlan.ringAt("2026-11-30", "06:45", zone)
        val next = AlarmPlan.nextRing(alarm(daily = true), zone, at, AlarmPlan.ringKey("a1", "2026-11-30"))
        assertEquals("2026-12-01", next?.date)
        val days = AlarmPlan.nextRing(alarm(daily = true), zone, at + 3 * 86_400_000L, null)
        assertEquals("2026-12-03", days?.date)
    }

    @Test
    fun startsSoftAndChangesTimeWithTheRemote() {
        assertTrue(AlarmPlan.rampVolume(0) < 0.2f)
        assertEquals(1f, AlarmPlan.rampVolume(60_000L), 0.001f)
        assertEquals("00:05", AlarmPlan.shift("23:05", hours = 1))
        assertEquals("23:55", AlarmPlan.shift("00:00", minutes = -5))
        assertEquals("06:50", AlarmPlan.shift("06:45", minutes = 5))
    }
}
