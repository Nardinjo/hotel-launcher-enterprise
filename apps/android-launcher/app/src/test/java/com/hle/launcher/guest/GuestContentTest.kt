package com.hle.launcher.guest

import com.hle.launcher.network.DeviceConfig
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class GuestContentTest {
    private val json = Json { ignoreUnknownKeys = true }

    // Shape of GET /api/v1/device/config as the server sends it.
    private val config = json.decodeFromString(
        DeviceConfig.serializer(),
        """
        {"device":{"id":"d1","name":"Room 202 TV"},
         "hotel":{"id":"h1","name":"Harbour View","timezone":"Europe/Tirane","phone":"","defaultLanguage":"sq",
                  "guestLanguages":["sq","en","it"],"welcomeMessages":{"sq":"Mirë se vini","en":"Welcome"},
                  "checkInTime":"14:00","checkOutTime":"11:00","wifiSsid":"HV-Guest","wifiPassword":"",
                  "logoUrl":"/media/hotels/h1/logo-ab.png","accentColor":"#F5B301","extra":1},
         "room":{"id":"r1","number":"202","floor":"2"},
         "generatedAt":"2026-11-28T12:00:00.000Z"}
        """,
    )

    private fun content(locale: String) = GuestContent.from(config, "http://10.0.0.5:4000", locale) { "Welcome to $it" }!!

    @Test
    fun `uses the tv language when the hotel offers it`() {
        assertEquals("Welcome", content("en-GB").welcome)
        assertEquals("Mirë se vini", content("sq").welcome)
    }

    @Test
    fun `falls back to the hotel's default language`() {
        assertEquals("Mirë se vini", content("de-DE").welcome)
        assertEquals("Mirë se vini", content("it").welcome) // offered, but no message written
    }

    @Test
    fun `builds absolute logo url, room, wifi and colour`() {
        val c = content("en")
        assertEquals("http://10.0.0.5:4000/media/hotels/h1/logo-ab.png", c.logoUrl)
        assertEquals("202", c.roomNumber)
        assertEquals("HV-Guest", c.wifiSsid)
        assertNull(c.wifiPassword)
        assertEquals(0xFFF5B301.toInt(), c.accentColor)
        assertEquals("Europe/Tirane", c.timezone)
    }

    @Test
    fun `greets a checked-in guest by name in their language`() {
        val withGuest = config.copy(guest = DeviceConfig.Guest(name = "Anna Müller", language = "de", departureDate = "2026-12-04"))
        val c = GuestContent.from(withGuest, "http://x", "en") { it }!!
        assertEquals("Willkommen, Anna Müller", c.guestGreeting)
        assertEquals("2026-12-04", c.departureDate)
        // The hotel has no German message, so the guest's language falls through to the TV's.
        assertEquals("Welcome", c.welcome)
    }

    @Test
    fun `greets in the hotel's message language when the guest has no preference`() {
        val withGuest = config.copy(guest = DeviceConfig.Guest(name = "Ben"))
        assertEquals("Mirë se erdhët, Ben", GuestContent.from(withGuest, "http://x", "sq") { it }!!.guestGreeting)
        assertEquals("Welcome, Ben", GuestContent.from(withGuest, "http://x", "en-GB") { it }!!.guestGreeting)
        val italian = config.copy(guest = DeviceConfig.Guest(name = "Carla", language = "it"))
        assertEquals("Benvenuto, Carla", GuestContent.from(italian, "http://x", "en") { it }!!.guestGreeting)
    }

    @Test
    fun `follows the language the guest picked on the welcome screen`() {
        val withGuest = config.copy(guest = DeviceConfig.Guest(name = "Ben", language = "sq"))
        val c = GuestContent.from(withGuest, "http://x", "sq", picked = "en") { it }!!
        assertEquals("Welcome", c.welcome)
        assertEquals("Welcome, Ben", c.guestGreeting)
    }

    @Test
    fun `reads the guest from the server config and has no greeting without one`() {
        val parsed = json.decodeFromString(
            DeviceConfig.serializer(),
            """{"device":{"id":"d1","name":"TV"},"guest":{"name":"Dita","language":null,"departureDate":null},"generatedAt":"x"}""",
        )
        assertEquals(DeviceConfig.Guest("Dita", null, null), parsed.guest)
        assertNull(content("en").guestGreeting)
        assertEquals("Welcome, Dita", GuestGreeting.format("xx", "Dita"))
    }

    @Test
    fun `has no content before the tv belongs to a hotel`() {
        assertNull(GuestContent.from(config.copy(hotel = null), "http://x", "en") { it })
        assertNull(GuestContent.parseColor("blue"))
    }
}
