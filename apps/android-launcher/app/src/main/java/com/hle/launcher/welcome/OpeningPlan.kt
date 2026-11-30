package com.hle.launcher.welcome

/** Decisions behind the opening screen, free of Android so they are unit-tested. */
object OpeningPlan {
    const val MIN_SECONDS = 2
    const val MAX_SECONDS = 10

    /** How long the opening screen stays, within the limits the dashboard allows. */
    fun millis(seconds: Int): Long = seconds.coerceIn(MIN_SECONDS, MAX_SECONDS) * 1_000L

    /**
     * The monogram shown when the hotel has no logo: the first letters of the first two words,
     * skipping "Hotel" and "The" ("Hotel Aurora Bay" is "AB"); one letter for a one-word name.
     */
    fun initials(hotelName: String): String {
        val words = hotelName.split(Regex("[\\s\\-&]+")).filter { it.isNotBlank() }
        val meaningful = words.filterNot { it.lowercase() in SKIP }.ifEmpty { words }
        return meaningful.take(2).mapNotNull { w -> w.firstOrNull { it.isLetterOrDigit() }?.uppercaseChar() }.joinToString("")
    }

    private val SKIP = setOf("hotel", "the", "le", "la", "il", "das", "der", "die", "el", "hôtel", "otel")
}
