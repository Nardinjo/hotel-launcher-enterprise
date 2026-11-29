package com.hle.launcher.alarm

import com.hle.launcher.network.DeviceConfig
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** When the wake-up alarm rings, decided without Android so it is unit-tested. */
object AlarmPlan {
    /** A TV switched on a little after the alarm time still rings it. */
    const val LATE_GRACE_MS = 10 * 60_000L

    /** The instant [time] (HH:mm) happens on [date] (YYYY-MM-DD) in [timeZone]. */
    fun ringAt(date: String, time: String, timeZone: String): Long {
        val d = date.split('-').map { it.toIntOrNull() ?: 0 }
        val t = time.split(':').map { it.toIntOrNull() ?: 0 }
        return Calendar.getInstance(TimeZone.getTimeZone(timeZone)).apply {
            clear()
            set(d.getOrElse(0) { 1970 }, d.getOrElse(1) { 1 } - 1, d.getOrElse(2) { 1 }, t.getOrElse(0) { 0 }, t.getOrElse(1) { 0 }, 0)
        }.timeInMillis
    }

    /** YYYY-MM-DD plus whole days. */
    fun addDays(date: String, days: Int): String {
        val d = date.split('-').map { it.toIntOrNull() ?: 0 }
        val c = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            clear()
            set(d.getOrElse(0) { 1970 }, d.getOrElse(1) { 1 } - 1, d.getOrElse(2) { 1 })
            add(Calendar.DAY_OF_MONTH, days)
        }
        return String.format(Locale.ROOT, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
    }

    /** Identifies one ring of an alarm, so it rings once even if the TV restarts. */
    fun ringKey(alarmId: String, date: String) = "$alarmId@$date"

    /** The next ring of [alarm]: when, and on which hotel-local date. Null when it is over. */
    data class Ring(val atMillis: Long, val date: String)

    /**
     * The next time the alarm should ring on this TV. A ring this TV already did ([rungKey]) is
     * skipped; a one-time alarm missed by more than a few minutes is over, and a daily one moves on.
     */
    fun nextRing(alarm: DeviceConfig.WakeUpAlarm, timeZone: String, nowMillis: Long, rungKey: String?): Ring? {
        var date = alarm.date
        if (ringKey(alarm.id, date) == rungKey) {
            if (!alarm.repeatDaily) return null
            date = addDays(date, 1)
        }
        var at = ringAt(date, alarm.time, timeZone)
        if (at >= nowMillis - LATE_GRACE_MS) return Ring(at, date)
        if (!alarm.repeatDaily) return null
        repeat(MAX_CATCH_UP_DAYS) {
            date = addDays(date, 1)
            at = ringAt(date, alarm.time, timeZone)
            if (at >= nowMillis - LATE_GRACE_MS && ringKey(alarm.id, date) != rungKey) return Ring(at, date)
        }
        return null
    }

    /** Player volume while ringing: starts soft and rises to full over [rampMillis]. */
    fun rampVolume(elapsedMillis: Long, rampMillis: Long = 30_000L): Float =
        (START_VOLUME + (1f - START_VOLUME) * (elapsedMillis.coerceIn(0, rampMillis).toFloat() / rampMillis)).coerceIn(START_VOLUME, 1f)

    /** Changes an HH:mm time by whole hours and minutes, wrapping around midnight. */
    fun shift(time: String, hours: Int = 0, minutes: Int = 0): String {
        val t = time.split(':').map { it.toIntOrNull() ?: 0 }
        val total = Math.floorMod(t.getOrElse(0) { 0 } * 60 + t.getOrElse(1) { 0 } + hours * 60 + minutes, 24 * 60)
        return String.format(Locale.ROOT, "%02d:%02d", total / 60, total % 60)
    }

    private const val START_VOLUME = 0.15f
    private const val MAX_CATCH_UP_DAYS = 400
}
