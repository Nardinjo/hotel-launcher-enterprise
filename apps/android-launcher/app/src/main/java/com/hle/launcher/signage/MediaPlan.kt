package com.hle.launcher.signage

import com.hle.launcher.network.DeviceConfig
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** A moment as the hotel's clock shows it. */
data class LocalClock(val date: String, val day: Int, val minute: Int)

/**
 * When signage and the screensaver play. Mirrors `inWindow` and `activeSchedule` in the shared
 * package (packages/shared/src/media.ts), so the web admin's "on now" matches the TV.
 */
object MediaPlan {
    const val SIGNAGE = "signage"
    const val SCREENSAVER = "screensaver"
    /** After a guest leaves signage with a key, it waits this long on the home screen (SIGNAGE_RESUME_MINUTES). */
    const val SIGNAGE_RESUME_MS = 2 * 60_000L

    fun clock(timeZone: String, millis: Long): LocalClock {
        val zone = TimeZone.getTimeZone(timeZone)
        val c = Calendar.getInstance(zone).apply { timeInMillis = millis }
        val date = String.format(Locale.ROOT, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
        return LocalClock(date, c.get(Calendar.DAY_OF_WEEK) - 1, c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE))
    }

    fun minuteOfDay(hhmm: String): Int {
        val parts = hhmm.split(':')
        return (parts.getOrNull(0)?.toIntOrNull() ?: 0) * 60 + (parts.getOrNull(1)?.toIntOrNull() ?: 0)
    }

    private fun previousDay(c: LocalClock): LocalClock {
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            clear()
            set(c.date.substring(0, 4).toInt(), c.date.substring(5, 7).toInt() - 1, c.date.substring(8, 10).toInt())
            add(Calendar.DAY_OF_MONTH, -1)
        }
        val date = String.format(Locale.ROOT, "%04d-%02d-%02d", cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))
        return LocalClock(date, (c.day + 6) % 7, c.minute + 24 * 60)
    }

    private fun onDate(s: DeviceConfig.MediaSchedule, c: LocalClock): Boolean =
        c.day in s.daysOfWeek && (s.startDate == null || c.date >= s.startDate) && (s.endDate == null || c.date <= s.endDate)

    /** A window past midnight belongs to the day it starts on: Friday 22:00–02:00 also covers Saturday 01:00. */
    fun inWindow(s: DeviceConfig.MediaSchedule, c: LocalClock): Boolean {
        val start = minuteOfDay(s.startTime)
        val end = minuteOfDay(s.endTime)
        return when {
            start == end -> onDate(s, c)
            start < end -> onDate(s, c) && c.minute >= start && c.minute < end
            onDate(s, c) && c.minute >= start -> true
            else -> onDate(s, previousDay(c)) && c.minute < end
        }
    }

    /** The schedule that plays now: in its window, highest priority, then the latest start date. */
    fun active(schedules: List<DeviceConfig.MediaSchedule>, placement: String, c: LocalClock): DeviceConfig.MediaSchedule? {
        var best: DeviceConfig.MediaSchedule? = null
        for (s in schedules) {
            if (s.placement != placement || s.items.isEmpty() || !inWindow(s, c)) continue
            val b = best
            if (b == null || s.priority > b.priority || (s.priority == b.priority && (s.startDate ?: "") > (b.startDate ?: ""))) best = s
        }
        return best
    }

    /** Whether the screensaver should start: one is scheduled now and the home screen has been idle long enough. */
    fun screensaverDue(schedule: DeviceConfig.MediaSchedule?, idleMs: Long): Boolean =
        schedule != null && idleMs >= schedule.idleMinutes * 60_000L

    private val SHA256 = Regex("^[0-9a-fA-F]{64}$")
    private val EXTENSIONS = setOf("jpg", "jpeg", "png", "webp", "mp4", "webm")

    /** The local file name for an item: its checksum plus the server file's extension; null when either is unusable. */
    fun fileName(item: DeviceConfig.MediaItem): String? {
        val ext = item.url.substringBefore('?').substringAfterLast('/').substringAfterLast('.', "").lowercase(Locale.ROOT)
        if (!SHA256.matches(item.sha256) || ext !in EXTENSIONS) return null
        return "${item.sha256.lowercase(Locale.ROOT)}.$ext"
    }

    /** How long an item shows: images their seconds, videos until they end (null). */
    fun slideMillis(item: DeviceConfig.MediaItem): Long? =
        if (item.kind == "video") null else (item.durationSeconds * 1000).toLong().coerceAtLeast(1_000)
}
