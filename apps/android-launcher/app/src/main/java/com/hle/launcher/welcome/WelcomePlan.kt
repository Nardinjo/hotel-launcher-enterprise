package com.hle.launcher.welcome

import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.signage.LocalClock
import com.hle.launcher.signage.MediaPlan

/**
 * Decisions behind the welcome screen, kept free of Android so they are unit-tested. Mirrors
 * `promotionsForDay` and `translate` in the shared package (packages/shared/src/welcome.ts), so the
 * web admin's preview matches the TV.
 */
object WelcomePlan {
    const val EVERY_POWER_ON = "every_power_on"
    const val NEW_GUEST = "new_guest"
    /** No welcome screen at power-on; the settings still fill the guest menu. */
    const val NEVER = "never"

    /** Words used before the server's labels arrive, or if a label is missing. */
    private val ENGLISH = mapOf(
        "welcome" to "Welcome", "welcomeBack" to "Welcome back", "room" to "Room", "wifi" to "Wi-Fi", "network" to "Network", "password" to "Password",
        "scanToConnect" to "Scan to connect", "checkOut" to "Check-out", "breakfast" to "Breakfast", "reception" to "Reception",
        "dial" to "Dial", "extension" to "ext.", "callReception" to "Call reception", "callRequested" to "Reception will call you shortly",
        "callPending" to "Reception already has your request", "todaysOffers" to "Today's offers", "language" to "Language",
        "continue" to "Continue", "hotelGuide" to "Hotel guide", "back" to "Back",
        "tile_about" to "About the hotel", "tile_hotel_info" to "Hotel info", "tile_dining" to "Restaurant & room service",
        "lunch" to "Lunch", "dinner" to "Dinner", "mealTimes" to "Restaurant hours", "watchTv" to "Watch TV", "apps" to "Apps",
        "messages" to "Messages", "weather" to "Weather", "wakeUp" to "Wake-up alarm", "noAlarm" to "No alarm set",
        "alarmSetFor" to "Alarm set for", "setAlarm" to "Set alarm", "cancelAlarm" to "Turn off alarm", "everyDay" to "Every day",
        "once" to "Once", "today" to "Today", "tomorrow" to "Tomorrow", "goodMorning" to "Good morning", "snooze" to "Snooze",
        "stop" to "Stop", "setByReception" to "Set by reception", "streaming" to "Streaming",
        "castToTv" to "Cast to this TV", "castHeadline" to "Watch your own shows on the big screen",
        "castStepWifi" to "Join the hotel Wi-Fi", "castStepWifiText" to "Scan the code with your phone camera.",
        "castStepApp" to "Open your app", "castStepAppText" to "Netflix, YouTube, your photos and more.",
        "castStepTap" to "Tap the cast button", "castStepTapText" to "Choose this TV:", "scanWithPhone" to "Scan with your phone camera",
    )

    /** One of the screen's words in English, for TVs whose hotel has no welcome screen. */
    fun english(key: String): String = ENGLISH[key] ?: key

    /** Minutes since midnight of an HH:mm time; 0 when malformed. */
    fun minuteOf(hhmm: String): Int {
        val parts = hhmm.split(':')
        val h = parts.getOrNull(0)?.toIntOrNull() ?: return 0
        val m = parts.getOrNull(1)?.toIntOrNull() ?: return 0
        return (h * 60 + m).coerceIn(0, 24 * 60 - 1)
    }

    /**
     * Whether the welcome screen should open now. It opens only after the TV was switched on (or the
     * launcher restarted); with `new_guest`, only for a stay it has not been shown for yet.
     */
    fun shouldShow(welcome: DeviceConfig.Welcome?, poweredOn: Boolean, stayKey: String?, lastShownStay: String?): Boolean {
        if (welcome == null || !poweredOn) return false
        return when (welcome.showOn) {
            NEW_GUEST -> stayKey != null && stayKey != lastShownStay
            NEVER -> false
            else -> true
        }
    }

    /** Identifies the current stay; null when the room is vacant. */
    fun stayKey(guest: DeviceConfig.Guest?): String? = guest?.let { it.stayId ?: "${it.name}|${it.departureDate ?: ""}" }

    /**
     * The language to show: the one the guest picked on the switcher, else the checked-in guest's,
     * else the TV's own ("de-AT" matching "de"), else the hotel default; only languages the hotel offers.
     */
    fun language(languages: List<String>, picked: String?, guestLanguage: String?, locale: String): String {
        val offered = languages.ifEmpty { listOf("en") }
        return listOfNotNull(picked, guestLanguage, locale, locale.substringBefore('-'))
            .firstOrNull { it in offered } ?: offered.first()
    }

    /** Text in `language`, else the default language, else any language that has it. */
    fun translate(text: Map<String, String>, language: String, fallback: String): String =
        text[language]?.trim()?.ifEmpty { null }
            ?: text[fallback]?.trim()?.ifEmpty { null }
            ?: text.values.firstOrNull { it.isNotBlank() }?.trim()
            ?: ""

    /** One of the screen's own words in `language`. */
    fun label(welcome: DeviceConfig.Welcome, language: String, key: String): String =
        welcome.labels[language]?.get(key)
            ?: welcome.labels[welcome.languages.firstOrNull()]?.get(key)
            ?: ENGLISH[key]
            ?: key

    /**
     * Promotions to show today: on one of their days, inside their dates, and not over yet (a
     * 17:00–19:00 happy hour shows until 19:00). One that runs past midnight still shows that night.
     */
    fun promotionsForDay(promotions: List<DeviceConfig.Welcome.Promotion>, clock: LocalClock): List<DeviceConfig.Welcome.Promotion> =
        promotions.filter { p ->
            if (clock.day !in p.daysOfWeek) return@filter false
            if (p.startDate != null && clock.date < p.startDate) return@filter false
            if (p.endDate != null && clock.date > p.endDate) return@filter false
            val start = MediaPlan.minuteOfDay(p.startTime)
            val end = MediaPlan.minuteOfDay(p.endTime)
            start == end || end < start || clock.minute < end
        }

    /** "17:00–19:00", or null for an all-day offer. */
    fun hours(start: String, end: String): String? = if (start == end) null else "$start–$end"

    /** "Dial +355 4 222 3333 · ext. 9", "ext. 9", or null when there is nothing to dial. */
    fun receptionLine(reception: DeviceConfig.Welcome.Reception, dial: String, extension: String): String? {
        val phone = reception.phone.trim()
        val ext = reception.extension.trim()
        return when {
            phone.isNotEmpty() && ext.isNotEmpty() -> "$dial $phone · $extension $ext"
            phone.isNotEmpty() -> "$dial $phone"
            ext.isNotEmpty() -> "$extension $ext"
            else -> null
        }
    }

    /** How long the power-on media may play. */
    fun introMillis(intro: DeviceConfig.Welcome.Intro): Long = intro.maxSeconds.coerceIn(5, 600) * 1_000L

    /** Player volume, 0–1. */
    fun introVolume(intro: DeviceConfig.Welcome.Intro): Float = intro.volumePercent.coerceIn(0, 100) / 100f

    /** Weather symbol for a condition, matching the web preview. */
    fun weatherSymbol(condition: String): String = when (condition) {
        "clear" -> "☀"
        "partly_cloudy" -> "⛅"
        "cloudy" -> "☁"
        "fog" -> "🌫"
        "drizzle", "showers" -> "🌦"
        "rain" -> "🌧"
        "snow" -> "❄"
        "thunderstorm" -> "⛈"
        else -> "☁"
    }

    /** Absolute URL of a server path. */
    fun absolute(serverUrl: String, path: String?): String? = path?.let { if (it.startsWith("http")) it else serverUrl.trimEnd('/') + it }
}
