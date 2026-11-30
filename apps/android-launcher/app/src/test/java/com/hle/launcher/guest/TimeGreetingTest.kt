package com.hle.launcher.guest

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TimeGreetingTest {
    @Test
    fun `greets by the hotel's time of day`() {
        assertEquals("Good morning", TimeGreeting.format("en", 7 * 60))
        assertEquals("Good afternoon", TimeGreeting.format("en", 12 * 60))
        assertEquals("Good evening", TimeGreeting.format("en", 21 * 60 + 30))
        assertEquals("Good evening", TimeGreeting.format("en", 2 * 60))
    }

    @Test
    fun `speaks the guest's language and falls back to English`() {
        assertEquals("Mirëmbrëma", TimeGreeting.format("sq", 20 * 60))
        assertEquals("Guten Morgen", TimeGreeting.format("de-AT", 8 * 60))
        assertEquals("Good morning", TimeGreeting.format("xx", 8 * 60))
    }

    @Test
    fun `reminds of check-out only on the last two days`() {
        assertEquals("Check-out today, 11:00", TimeGreeting.checkOut("en", "2026-11-30", "2026-11-30", "11:00"))
        assertEquals("Check-out tomorrow, 11:00", TimeGreeting.checkOut("en", "2026-11-30", "2026-12-01", "11:00"))
        assertEquals("Largimi nesër, 10:00", TimeGreeting.checkOut("sq", "2026-12-31", "2027-01-01", "10:00"))
        assertNull(TimeGreeting.checkOut("en", "2026-11-30", "2026-12-03", "11:00"))
        assertNull(TimeGreeting.checkOut("en", "2026-11-30", null, "11:00"))
        assertNull(TimeGreeting.checkOut("en", "2026-11-30", "not a date", "11:00"))
    }

    @Test
    fun `counts days across months and leap years`() {
        assertEquals(0L, TimeGreeting.dayNumber("1970-01-01"))
        assertEquals(1L, TimeGreeting.dayNumber("2024-03-01")!! - TimeGreeting.dayNumber("2024-02-29")!!)
        assertEquals(20787L, TimeGreeting.dayNumber("2026-11-30"))
    }
}
