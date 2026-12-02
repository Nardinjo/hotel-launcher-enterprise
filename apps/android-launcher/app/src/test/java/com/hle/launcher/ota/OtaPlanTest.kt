package com.hle.launcher.ota

import com.hle.launcher.network.DeviceConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OtaPlanTest {
    private fun ota(versionCode: Long = 5, start: String = "02:00", end: String = "05:00", immediate: Boolean = false) = DeviceConfig.Ota(
        campaignId = "c1",
        build = DeviceConfig.Release("b$versionCode", versionCode, "1.$versionCode", "ab", 100, "/api/v1/device/ota/builds/b$versionCode/apk"),
        windowStart = start,
        windowEnd = end,
        immediate = immediate,
    )

    private fun next(ota: DeviceConfig.Ota?, own: Int = 4, canInstall: Boolean = true, now: Int = 3 * 60, home: Boolean = true, retryAt: Long? = null) =
        OtaPlan.next(ota, own, canInstall, now, home, retryAt, nowMillis = 1_000)

    @Test
    fun readsTimesAndWindowsThatCrossMidnight() {
        assertEquals(150, OtaPlan.minutes("02:30"))
        assertNull(OtaPlan.minutes("24:00"))
        assertNull(OtaPlan.minutes("7"))
        assertTrue(OtaPlan.inWindow(2 * 60, "02:00", "05:00"))
        assertFalse(OtaPlan.inWindow(5 * 60, "02:00", "05:00"))
        assertTrue(OtaPlan.inWindow(23 * 60 + 30, "23:00", "04:00"))
        assertTrue(OtaPlan.inWindow(60, "23:00", "04:00"))
        assertFalse(OtaPlan.inWindow(12 * 60, "23:00", "04:00"))
        assertTrue(OtaPlan.inWindow(12 * 60, "00:00", "00:00"))
        assertFalse(OtaPlan.inWindow(60, "bad", "04:00"))
    }

    @Test
    fun installsOnlyWhenEverythingAllows() {
        assertEquals(OtaStep.None, next(null))
        assertEquals(OtaStep.Install, next(ota()))
        assertEquals(OtaStep.ReportUpdated, next(ota(), own = 5))
        assertEquals(OtaStep.ReportUpdated, next(ota(), own = 6))
        assertEquals(OtaStep.NeedsSetup, next(ota(), canInstall = false))
        assertEquals(OtaStep.Wait("outside the update window"), next(ota(), now = 12 * 60))
        assertEquals(OtaStep.Wait("the TV is in use"), next(ota(), home = false))
        assertEquals(OtaStep.Wait("retrying after a failure"), next(ota(), retryAt = 5_000))
        assertEquals(OtaStep.Install, next(ota(), retryAt = 500))
        assertEquals(OtaStep.Install, next(ota(start = "00:00", end = "00:00"), now = 12 * 60))
    }

    @Test
    fun installsAPickForThisTvAtOnceOrAsksOnTheTv() {
        val pick = ota(immediate = true)
        assertEquals(OtaStep.Install, next(pick, now = 12 * 60, home = false))
        assertEquals(OtaStep.Prompt, next(pick, canInstall = false, home = false))
        assertEquals(OtaStep.ReportUpdated, next(pick, own = 5))
        assertEquals(OtaStep.Wait("retrying after a failure"), next(pick, canInstall = false, retryAt = 5_000))
    }
}
