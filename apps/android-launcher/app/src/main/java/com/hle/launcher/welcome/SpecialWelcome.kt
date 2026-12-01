package com.hle.launcher.welcome

import com.hle.launcher.network.DeviceConfig

/**
 * The welcome screen's special greeting: "Welcome back" for a guest who has stayed before, or the
 * season's (e.g. Christmas) between its dates. A returning guest's title and message come first; a
 * season still brings its photo.
 */
object SpecialWelcome {
    data class Pick(
        /** Small gold title over the name. */
        val title: String,
        /** In place of the hotel's welcome message; empty keeps it. */
        val message: String,
        /** In place of the welcome photo; null keeps it. */
        val photoUrl: String?,
        val returning: Boolean,
    )

    /** [today] is the hotel-local date, YYYY-MM-DD. Null when nothing special applies. */
    fun pick(welcome: DeviceConfig.Welcome, guest: DeviceConfig.Guest?, today: String, language: String, fallback: String): Pick? {
        val season = welcome.seasons.firstOrNull { today >= it.startDate && today <= it.endDate }
        val returning = welcome.returning?.takeIf { guest?.returning == true }
        if (season == null && returning == null) return null
        val tr = { text: Map<String, String> -> WelcomePlan.translate(text, language, fallback) }
        val title = when {
            returning != null -> tr(returning.title).ifEmpty { WelcomePlan.label(welcome, language, "welcomeBack") }
            else -> tr(season!!.title)
        }
        val message = returning?.let { tr(it.message) }?.ifEmpty { null } ?: season?.let { tr(it.message) }.orEmpty()
        return Pick(title, message, season?.photoUrl, returning != null)
    }
}
