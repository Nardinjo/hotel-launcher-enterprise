package com.hle.launcher.guest

import com.hle.launcher.network.DeviceConfig

/** What the home screen shows, derived from the server configuration and the TV's locale. */
data class GuestContent(
    val hotelName: String,
    /** IANA zone of the hotel, so the clock is right even if the TV's own zone is not set. */
    val timezone: String,
    val welcome: String,
    val roomNumber: String?,
    val wifiSsid: String?,
    val wifiPassword: String?,
    val checkOutTime: String,
    val accentColor: Int?,
    val logoUrl: String?,
) {
    companion object {
        /**
         * Picks the welcome message in the TV's language when the hotel offers it (matching "en-GB"
         * to "en"), otherwise the hotel's default language, otherwise a generic greeting.
         */
        fun from(config: DeviceConfig, serverUrl: String, locale: String, fallbackWelcome: (String) -> String): GuestContent? {
            val hotel = config.hotel ?: return null
            val language = listOf(locale, locale.substringBefore('-'), hotel.defaultLanguage)
                .firstOrNull { !hotel.welcomeMessages[it].isNullOrBlank() }
            return GuestContent(
                hotelName = hotel.name,
                timezone = hotel.timezone,
                welcome = language?.let { hotel.welcomeMessages[it] } ?: fallbackWelcome(hotel.name),
                roomNumber = config.room?.number,
                wifiSsid = hotel.wifiSsid.ifBlank { null },
                wifiPassword = hotel.wifiPassword.ifBlank { null },
                checkOutTime = hotel.checkOutTime,
                accentColor = parseColor(hotel.accentColor),
                logoUrl = hotel.logoUrl?.let { if (it.startsWith("http")) it else serverUrl.trimEnd('/') + it },
            )
        }

        /** #RRGGBB to an opaque ARGB int; null when malformed. */
        fun parseColor(hex: String): Int? {
            if (!Regex("^#[0-9A-Fa-f]{6}$").matches(hex)) return null
            return (0xFF000000L or hex.substring(1).toLong(16)).toInt()
        }
    }
}
