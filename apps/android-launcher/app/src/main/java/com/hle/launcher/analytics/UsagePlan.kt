package com.hle.launcher.analytics

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** One thing worth counting: a channel watched for a while, or an app opened. */
data class UsageEvent(
    val id: String,
    /** channel or app. */
    val kind: String,
    val subject: String,
    val label: String,
    val startedAt: Long,
    val seconds: Int,
)

/**
 * Turns "this channel is playing" and "playback stopped" into viewing sessions. Channels left
 * within [MIN_SECONDS] are zapping and are not counted; the server rejects sessions longer
 * than [MAX_SECONDS], so those are cut there.
 */
class ViewingTracker(
    private val clock: () -> Long,
    private val newId: () -> String,
    private val record: (UsageEvent) -> Unit,
) {
    private data class Watching(val channelId: String, val name: String, val since: Long)

    private var current: Watching? = null

    /** The channel is on screen. Calling it again for the same channel changes nothing. */
    fun playing(channelId: String, name: String) {
        if (current?.channelId == channelId) return
        stopped()
        current = Watching(channelId, name, clock())
    }

    /** Nothing is on screen any more: the guest changed channel, left the player or playback failed. */
    fun stopped() {
        val watching = current ?: return
        current = null
        val seconds = ((clock() - watching.since) / 1000).coerceAtMost(MAX_SECONDS.toLong()).toInt()
        if (seconds >= MIN_SECONDS) record(UsageEvent(newId(), KIND_CHANNEL, watching.channelId, watching.name, watching.since, seconds))
    }

    companion object {
        const val MIN_SECONDS = 10
        const val MAX_SECONDS = 86_400
    }
}

object UsagePlan {
    /** Events per upload; the server takes at most 500. */
    const val BATCH = 200
    /** Events kept on a TV that cannot reach the server; the oldest go first. */
    const val KEEP = 5_000

    fun isoUtc(millis: Long): String =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(millis))
}

const val KIND_CHANNEL = "channel"
const val KIND_APP = "app"
