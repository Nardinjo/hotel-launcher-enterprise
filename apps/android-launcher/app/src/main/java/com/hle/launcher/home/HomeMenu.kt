package com.hle.launcher.home

import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.WeatherReport
import com.hle.launcher.ui.MenuIcon.Glyph
import com.hle.launcher.welcome.WelcomePlan

/** One card of the guest menu on the home screen. */
data class MenuEntry(
    /** Stable across updates, so the focus stays on the same card. */
    val id: String,
    val action: Action,
    val title: String,
    val subtitle: String?,
    val glyph: Glyph,
    /** Photo for the card, relative to the server or absolute. */
    val imageUrl: String? = null,
) {
    sealed interface Action {
        data object WatchTv : Action
        data object Streaming : Action
        data class Tile(val tileId: String) : Action
        data object Weather : Action
        data object Reception : Action
        data object Meals : Action
        data object Alarm : Action
        data object Messages : Action
        data object Cast : Action
    }
}

/** What the guest menu shows, decided without Android so it is unit-tested. */
object HomeMenu {
    /** What a card can say about the room right now. */
    data class State(
        val hasLiveTv: Boolean,
        /** Apps the Streaming card would list, and the first few names. */
        val streamingApps: Int = 0,
        val streamingNames: List<String> = emptyList(),
        val unreadMessages: Int,
        val messageCount: Int,
        val weather: WeatherReport?,
        val alarm: DeviceConfig.WakeUpAlarm?,
        /** Minutes since midnight on the hotel's clock. */
        val minuteOfDay: Int,
    )

    /**
     * The cards in the order guests expect them: TV, streaming apps, casting from a phone, about the hotel, weather, reception, information,
     * restaurant hours, the restaurant menu, the wake-up alarm, the hotel's other tiles, messages.
     */
    fun entries(welcome: DeviceConfig.Welcome?, language: String, state: State): List<MenuEntry> {
        val label = { key: String -> if (welcome != null) WelcomePlan.label(welcome, language, key) else WelcomePlan.english(key) }
        val fallback = welcome?.languages?.firstOrNull() ?: language
        val out = mutableListOf<MenuEntry>()
        if (state.hasLiveTv) out += MenuEntry("tv", MenuEntry.Action.WatchTv, label("watchTv"), null, Glyph.TV)
        if (welcome?.streaming != null && state.streamingApps > 0) {
            out += MenuEntry("streaming", MenuEntry.Action.Streaming, label("streaming"), state.streamingNames.take(3).joinToString(" · ").ifBlank { null }, Glyph.APPS)
        }
        welcome?.takeIf { it.cast }?.let { w -> out += MenuEntry("cast", MenuEntry.Action.Cast, label("castToTv"), w.wifi?.ssid, Glyph.CAST) }

        val tiles = welcome?.tiles.orEmpty()
        val used = mutableSetOf<String>()
        fun tilesOf(kind: String) = tiles.filter { it.kind == kind }.forEach { t ->
            used += t.id
            out += tileEntry(t, language, fallback)
        }

        tilesOf("about")
        welcome?.weather?.let { place ->
            val w = state.weather
            val subtitle = w?.let { "${it.temperature}° · ${label("weather_${it.condition}")}" } ?: place.locationName.ifBlank { null }
            out += MenuEntry("weather", MenuEntry.Action.Weather, label("weather"), subtitle, Glyph.WEATHER)
        }
        welcome?.reception?.let { r ->
            val line = WelcomePlan.receptionLine(r, label("dial"), label("extension"))
            out += MenuEntry("reception", MenuEntry.Action.Reception, label("reception"), line ?: label("callReception"), Glyph.RECEPTION)
        }
        tilesOf("hotel_info")
        if (welcome != null) {
            nextMeal(welcome, state.minuteOfDay)?.let { (key, meal) ->
                out += MenuEntry("meals", MenuEntry.Action.Meals, label("mealTimes"), "${label(key)} ${meal.startTime}–${meal.endTime}", Glyph.CLOCK)
            }
        }
        tilesOf("dining")
        if (welcome?.alarm != null) {
            val a = state.alarm
            out += MenuEntry("alarm", MenuEntry.Action.Alarm, label("wakeUp"), if (a != null) "${label("alarmSetFor")} ${a.time}" else label("noAlarm"), Glyph.ALARM)
        }
        tiles.filter { it.id !in used }.forEach { out += tileEntry(it, language, fallback) }
        if (state.messageCount > 0) {
            out += MenuEntry("messages", MenuEntry.Action.Messages, label("messages"), if (state.unreadMessages > 0) "${state.unreadMessages} ●" else null, Glyph.MESSAGE)
        }
        return out
    }

    private fun tileEntry(t: DeviceConfig.Welcome.Tile, language: String, fallback: String): MenuEntry {
        val glyph = when (t.kind) {
            "about" -> Glyph.HOTEL
            "hotel_info" -> Glyph.INFO
            "dining" -> Glyph.MENU
            "spa" -> Glyph.SPA
            "nearby" -> Glyph.PLACE
            else -> Glyph.STAR
        }
        return MenuEntry("tile:${t.id}", MenuEntry.Action.Tile(t.id), WelcomePlan.translate(t.title, language, fallback), null, glyph, t.imageUrl)
    }

    /** The meals the hotel lists, in the order of the day. */
    fun meals(welcome: DeviceConfig.Welcome): List<Pair<String, DeviceConfig.Welcome.Meal>> =
        listOfNotNull(welcome.breakfast?.let { "breakfast" to it }, welcome.lunch?.let { "lunch" to it }, welcome.dinner?.let { "dinner" to it })

    /** The meal being served now or next today; after the last one, tomorrow's first. */
    fun nextMeal(welcome: DeviceConfig.Welcome, minuteOfDay: Int): Pair<String, DeviceConfig.Welcome.Meal>? {
        val all = meals(welcome)
        return all.firstOrNull { WelcomePlan.minuteOf(it.second.endTime) > minuteOfDay } ?: all.firstOrNull()
    }

    /** Part of the day for the greeting: morning until noon. */
    fun isMorning(minuteOfDay: Int): Boolean = minuteOfDay in 4 * 60 until 12 * 60
}
