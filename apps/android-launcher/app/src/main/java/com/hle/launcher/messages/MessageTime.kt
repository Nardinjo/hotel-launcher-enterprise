package com.hle.launcher.messages

import java.text.DateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** "14:05" for messages from today on the hotel's clock, otherwise "4 Dec, 14:05". */
internal fun formatSent(iso: String, timeZone: String?, nowMillis: Long = System.currentTimeMillis()): String? {
    val millis = MessagePlan.parseIso(iso) ?: return null
    val zone = timeZone?.let(TimeZone::getTimeZone) ?: TimeZone.getDefault()
    val locale = Locale.getDefault()
    val day = DateFormat.getDateInstance(DateFormat.MEDIUM, locale).apply { this.timeZone = zone }
    val time = DateFormat.getTimeInstance(DateFormat.SHORT, locale).apply { this.timeZone = zone }
    val sent = Date(millis)
    return if (day.format(sent) == day.format(Date(nowMillis))) time.format(sent) else "${day.format(sent)}, ${time.format(sent)}"
}
