package com.hle.launcher.guest

import com.hle.launcher.network.DeviceConfig

/** What the home screen shows, derived from the server configuration and the TV's locale. */
data class GuestContent(
    val hotelName: String,
    /** IANA zone of the hotel, so the clock is right even if the TV's own zone is not set. */
    val timezone: String,
    val welcome: String,
    /** "Welcome, Anna Müller" in the guest's language, when a guest is checked in. */
    val guestGreeting: String?,
    /** Guest's departure date (YYYY-MM-DD), when known. */
    val departureDate: String?,
    val roomNumber: String?,
    val wifiSsid: String?,
    val wifiPassword: String?,
    val checkOutTime: String,
    val accentColor: Int?,
    val logoUrl: String?,
    /** Language of the greetings: the one the guest picked, else theirs, else the TV's or the hotel's. */
    val language: String = "en",
) {
    companion object {
        /**
         * Picks the welcome message in the language the guest chose on the welcome screen
         * ([picked]), else the checked-in guest's language, else the TV's language when
         * the hotel offers it (matching "en-GB" to "en"), else the hotel's default language, else a
         * generic greeting.
         */
        fun from(config: DeviceConfig, serverUrl: String, locale: String, picked: String? = null, fallbackWelcome: (String) -> String): GuestContent? {
            val hotel = config.hotel ?: return null
            val guest = config.guest
            val preferred = listOfNotNull(picked, guest?.language, locale, locale.substringBefore('-'), hotel.defaultLanguage)
            val language = preferred.firstOrNull { !hotel.welcomeMessages[it].isNullOrBlank() }
            val greetingLanguage = picked ?: guest?.language ?: preferred.firstOrNull { GuestGreeting.supports(it) } ?: hotel.defaultLanguage
            return GuestContent(
                hotelName = hotel.name,
                timezone = hotel.timezone,
                welcome = language?.let { hotel.welcomeMessages[it] } ?: fallbackWelcome(hotel.name),
                guestGreeting = guest?.name?.takeIf { it.isNotBlank() }?.let { GuestGreeting.format(greetingLanguage, it) },
                departureDate = guest?.departureDate,
                roomNumber = config.room?.number,
                wifiSsid = hotel.wifiSsid.ifBlank { null },
                wifiPassword = hotel.wifiPassword.ifBlank { null },
                checkOutTime = hotel.checkOutTime,
                accentColor = parseColor(hotel.accentColor),
                logoUrl = hotel.logoUrl?.let { if (it.startsWith("http")) it else serverUrl.trimEnd('/') + it },
                language = greetingLanguage,
            )
        }

        /** #RRGGBB to an opaque ARGB int; null when malformed. */
        fun parseColor(hex: String): Int? {
            if (!Regex("^#[0-9A-Fa-f]{6}$").matches(hex)) return null
            return (0xFF000000L or hex.substring(1).toLong(16)).toInt()
        }
    }
}
