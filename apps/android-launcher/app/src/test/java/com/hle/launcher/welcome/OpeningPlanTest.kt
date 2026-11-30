package com.hle.launcher.welcome

import org.junit.Assert.assertEquals
import org.junit.Test

class OpeningPlanTest {
    @Test
    fun keepsTheOpeningScreenShort() {
        assertEquals(4_000L, OpeningPlan.millis(4))
        assertEquals(2_000L, OpeningPlan.millis(0))
        assertEquals(10_000L, OpeningPlan.millis(60))
    }

    @Test
    fun makesAMonogramFromTheHotelName() {
        assertEquals("AB", OpeningPlan.initials("Aurora Bay"))
        assertEquals("AB", OpeningPlan.initials("Hotel Aurora Bay & Spa"))
        assertEquals("GR", OpeningPlan.initials("The Grand-Royal"))
        assertEquals("H", OpeningPlan.initials("Hotel"))
        assertEquals("", OpeningPlan.initials(""))
    }
}
