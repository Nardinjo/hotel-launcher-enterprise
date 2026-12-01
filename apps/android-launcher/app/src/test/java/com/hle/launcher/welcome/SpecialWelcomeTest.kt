package com.hle.launcher.welcome

import com.hle.launcher.network.DeviceConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SpecialWelcomeTest {
    private val christmas = DeviceConfig.Welcome.Season(
        id = "xmas",
        title = mapOf("en" to "Season's greetings"),
        message = mapOf("en" to "A warm and peaceful Christmas."),
        photoUrl = "/media/library/xmas.jpg",
        startDate = "2026-12-20",
        endDate = "2026-12-26",
    )
    private val welcome = DeviceConfig.Welcome(
        languages = listOf("en", "de"),
        labels = mapOf("de" to mapOf("welcomeBack" to "Willkommen zurück")),
        returning = DeviceConfig.Welcome.Returning(message = mapOf("en" to "Lovely to see you again.")),
        seasons = listOf(christmas),
    )
    private val guest = DeviceConfig.Guest(name = "Anna", returning = false)
    private val back = guest.copy(returning = true)

    @Test
    fun showsTheSeasonOnlyBetweenItsDates() {
        assertNull(SpecialWelcome.pick(welcome, guest, "2026-12-19", "en", "en"))
        val first = SpecialWelcome.pick(welcome, guest, "2026-12-20", "en", "en")!!
        assertEquals("Season's greetings", first.title)
        assertEquals("A warm and peaceful Christmas.", first.message)
        assertEquals("/media/library/xmas.jpg", first.photoUrl)
        assertFalse(first.returning)
        assertEquals("Season's greetings", SpecialWelcome.pick(welcome, null, "2026-12-26", "en", "en")!!.title)
        assertNull(SpecialWelcome.pick(welcome, guest, "2026-12-27", "en", "en"))
    }

    @Test
    fun welcomesAReturningGuestFirstAndKeepsTheSeasonPhoto() {
        val pick = SpecialWelcome.pick(welcome, back, "2026-12-24", "de", "en")!!
        assertTrue(pick.returning)
        assertEquals("Willkommen zurück", pick.title)
        assertEquals("Lovely to see you again.", pick.message)
        assertEquals("/media/library/xmas.jpg", pick.photoUrl)

        val outOfSeason = SpecialWelcome.pick(welcome, back, "2026-11-30", "en", "en")!!
        assertEquals("Welcome back", outOfSeason.title)
        assertNull(outOfSeason.photoUrl)
    }

    @Test
    fun usesTheSeasonMessageWhenTheReturningOneIsEmpty() {
        val w = welcome.copy(returning = DeviceConfig.Welcome.Returning(title = mapOf("en" to "Welcome home")))
        val pick = SpecialWelcome.pick(w, back, "2026-12-24", "en", "en")!!
        assertEquals("Welcome home", pick.title)
        assertEquals("A warm and peaceful Christmas.", pick.message)
    }

    @Test
    fun ignoresReturningGuestsWhenTheHotelSwitchedItOff() {
        assertNull(SpecialWelcome.pick(welcome.copy(returning = null, seasons = emptyList()), back, "2026-12-24", "en", "en"))
    }
}
