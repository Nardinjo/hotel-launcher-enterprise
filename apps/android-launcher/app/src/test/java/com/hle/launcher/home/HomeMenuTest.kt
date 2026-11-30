package com.hle.launcher.home

import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.WeatherReport
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HomeMenuTest {
    private fun tile(id: String, kind: String, title: String = id) = DeviceConfig.Welcome.Tile(id = id, kind = kind, title = mapOf("en" to title))

    private val welcome = DeviceConfig.Welcome(
        languages = listOf("en"),
        labels = mapOf("en" to mapOf("weather" to "Weather", "reception" to "Reception", "mealTimes" to "Restaurant hours", "breakfast" to "Breakfast", "dinner" to "Dinner", "wakeUp" to "Wake-up alarm", "noAlarm" to "No alarm set", "alarmSetFor" to "Alarm set for", "watchTv" to "Watch TV", "streaming" to "Streaming", "weather_clear" to "Clear", "messages" to "Messages", "dial" to "Dial", "extension" to "ext.")),
        weather = DeviceConfig.Welcome.Weather(locationName = "Tirana"),
        reception = DeviceConfig.Welcome.Reception(phone = "", extension = "9", callButton = true),
        breakfast = DeviceConfig.Welcome.Meal("07:00", "10:30"),
        dinner = DeviceConfig.Welcome.Meal("19:00", "22:00"),
        tiles = listOf(tile("spa", "spa", "Spa"), tile("menu", "dining", "Restaurant menu"), tile("info", "hotel_info", "Info"), tile("about", "about", "About the hotel")),
        alarm = DeviceConfig.Welcome.Alarm(),
        streaming = DeviceConfig.Welcome.Streaming(),
    )

    private val state = HomeMenu.State(hasLiveTv = true, streamingApps = 2, streamingNames = listOf("Netflix", "YouTube"), unreadMessages = 0, messageCount = 0, weather = null, alarm = null, minuteOfDay = 9 * 60)

    @Test
    fun ordersTheMenuAsGuestsExpect() {
        val ids = HomeMenu.entries(welcome, "en", state).map { it.id }
        assertEquals(listOf("tv", "streaming", "tile:about", "weather", "reception", "tile:info", "meals", "tile:menu", "alarm", "tile:spa"), ids)
    }

    @Test
    fun saysSomethingUsefulOnEachCard() {
        val weather = WeatherReport(temperature = 18, condition = "clear")
        val alarm = DeviceConfig.WakeUpAlarm(id = "a", time = "06:45", date = "2026-11-30")
        val entries = HomeMenu.entries(welcome, "en", state.copy(weather = weather, alarm = alarm, minuteOfDay = 12 * 60, unreadMessages = 1, messageCount = 2)).associateBy { it.id }
        assertEquals("18° · Clear", entries.getValue("weather").subtitle)
        assertEquals("ext. 9", entries.getValue("reception").subtitle)
        assertEquals("Dinner 19:00–22:00", entries.getValue("meals").subtitle)
        assertEquals("Alarm set for 06:45", entries.getValue("alarm").subtitle)
        assertEquals("Netflix · YouTube", entries.getValue("streaming").subtitle)
        assertTrue(entries.containsKey("messages"))
    }

    @Test
    fun offersCastingRightAfterStreamingWhenTheHotelTurnsItOn() {
        val wifi = DeviceConfig.Welcome.Wifi(ssid = "Aurora-Guest", qrPayload = "WIFI:T:WPA;S:Aurora-Guest;;")
        val withCast = welcome.copy(cast = true, wifi = wifi, labels = mapOf("en" to welcome.labels.getValue("en") + ("castToTv" to "Cast to this TV")))
        val entries = HomeMenu.entries(withCast, "en", state)
        assertEquals(listOf("tv", "streaming", "cast", "tile:about"), entries.map { it.id }.take(4))
        val cast = entries.single { it.id == "cast" }
        assertEquals("Cast to this TV", cast.title)
        assertEquals("Aurora-Guest", cast.subtitle)
        assertEquals(MenuEntry.Action.Cast, cast.action)
        assertTrue(HomeMenu.entries(welcome, "en", state).none { it.id == "cast" })
    }

    @Test
    fun showsTheNextMealOfTheDay() {
        assertEquals("breakfast", HomeMenu.nextMeal(welcome, 8 * 60)?.first)
        assertEquals("dinner", HomeMenu.nextMeal(welcome, 11 * 60)?.first)
        assertEquals("breakfast", HomeMenu.nextMeal(welcome, 23 * 60)?.first)
    }

    @Test
    fun leavesOutWhatTheHotelHasNot() {
        val bare = HomeMenu.entries(null, "en", state.copy(hasLiveTv = false, streamingApps = 0))
        assertTrue(bare.isEmpty())
        val tvOnly = HomeMenu.entries(null, "en", state)
        assertEquals(listOf("tv"), tvOnly.map { it.id })
        assertEquals("Watch TV", tvOnly.single().title)
    }

    @Test
    fun opensStaffSettingsOnlyWithTheWholeSequence() {
        val keys = SecretKeys()
        val seq = SecretKeys.STAFF_SEQUENCE
        seq.dropLast(1).forEachIndexed { i, k -> assertEquals(false, keys.onKey(k, i * 100L)) }
        assertEquals(true, keys.onKey(seq.last(), 800L))
        // Too slow: the window has passed.
        val slow = SecretKeys(windowMs = 1_000L)
        seq.forEachIndexed { i, k -> if (i < seq.size - 1) slow.onKey(k, i * 500L) }
        assertEquals(false, slow.onKey(seq.last(), 4_000L))
    }
}
