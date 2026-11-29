package com.hle.launcher.iptv

import com.hle.launcher.network.ChannelList
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.Guide
import java.util.Calendar
import java.util.TimeZone

typealias LiveChannel = ChannelList.Channel

/**
 * Moves through the channel list the way a TV remote does: up and down wrap around, a typed number
 * jumps to that channel (or the nearest one above it), and "last" returns to the previous channel.
 */
class ChannelNavigator(channels: List<LiveChannel>) {
    val channels: List<LiveChannel> = channels.sortedBy { it.number }
    var current: LiveChannel? = null
        private set
    private var previous: LiveChannel? = null

    /** Starts on the remembered channel if it is still in the list, else the first one. */
    fun start(rememberedId: String?): LiveChannel? {
        current = channels.firstOrNull { it.id == rememberedId } ?: channels.firstOrNull()
        return current
    }

    fun up(): LiveChannel? = step(1)
    fun down(): LiveChannel? = step(-1)

    private fun step(delta: Int): LiveChannel? {
        if (channels.isEmpty()) return null
        val index = current?.let { channels.indexOf(it) }?.takeIf { it >= 0 } ?: 0
        return select(channels[(index + delta).mod(channels.size)])
    }

    /** The channel with this number, or the next one above it; null when there is none. */
    fun byNumber(number: Int): LiveChannel? = channels.firstOrNull { it.number >= number }?.let(::select)

    fun last(): LiveChannel? = previous?.takeIf { it in channels }?.let(::select)

    fun select(channel: LiveChannel): LiveChannel {
        if (channel != current) previous = current
        current = channel
        return channel
    }
}

/** Digits typed on the remote. The number is committed after a pause, or at once when it can't grow. */
class NumberEntry(private val maxDigits: Int = 4) {
    var digits: String = ""
        private set

    /** Adds a digit; returns true when the number is complete and should be committed now. */
    fun type(digit: Int): Boolean {
        require(digit in 0..9)
        if (digits.isEmpty() && digit == 0) return false
        digits += digit
        return digits.length >= maxDigits
    }

    /** The typed number, clearing the entry; null when nothing was typed. */
    fun commit(): Int? = digits.toIntOrNull().also { digits = "" }

    fun clear() {
        digits = ""
    }
}

data class Airing(
    val title: String,
    val description: String,
    val category: String,
    val startMillis: Long,
    val endMillis: Long,
) {
    /** How far through the programme `now` is, 0 to 1. */
    fun progress(now: Long): Float =
        if (endMillis <= startMillis) 0f else ((now - startMillis).toFloat() / (endMillis - startMillis)).coerceIn(0f, 1f)
}

/** The guide by channel, for "now" and "next" lookups. */
class GuideIndex(guide: Guide?) {
    private val byChannel: Map<String, List<Airing>> = (guide?.programmes ?: emptyList())
        .mapNotNull { p ->
            val start = parseIsoMillis(p.start) ?: return@mapNotNull null
            val end = parseIsoMillis(p.end) ?: return@mapNotNull null
            p.channelId to Airing(p.title, p.description, p.category, start, end)
        }
        .groupBy({ it.first }, { it.second })
        .mapValues { (_, list) -> list.sortedBy { it.startMillis } }

    fun now(channelId: String, at: Long): Airing? = byChannel[channelId]?.firstOrNull { it.startMillis <= at && it.endMillis > at }
    fun next(channelId: String, at: Long): Airing? = byChannel[channelId]?.firstOrNull { it.startMillis > at }

    /** When the stored guide runs out, to know when to fetch more. */
    val endsAt: Long? = byChannel.values.flatten().maxOfOrNull { it.endMillis }
}

/** What to download after a configuration change. */
data class SyncPlan(val clear: Boolean, val channels: Boolean, val guide: Boolean) {
    companion object {
        /** The guide is refetched hourly at most, unless a new one was imported. */
        const val GUIDE_MAX_AGE_MS = 60 * 60 * 1000L

        fun of(iptv: DeviceConfig.Iptv?, cached: ChannelList?, guideImportedAt: String?, guideFetchedAt: Long, now: Long): SyncPlan {
            if (iptv == null) return SyncPlan(clear = cached != null, channels = false, guide = false)
            val channels = cached == null || cached.lineupId != iptv.lineupId || cached.version != iptv.version
            val guide = channels || guideImportedAt != iptv.guideUpdatedAt || now - guideFetchedAt > GUIDE_MAX_AGE_MS
            return SyncPlan(clear = false, channels = channels, guide = guide)
        }
    }
}

private val ISO = Regex("""^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$""")

/** Parses the server's ISO-8601 timestamps without java.time, which needs Android 8. */
fun parseIsoMillis(value: String): Long? {
    val m = ISO.matchEntire(value.trim()) ?: return null
    val g = m.groupValues
    val calendar = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
        clear()
        set(g[1].toInt(), g[2].toInt() - 1, g[3].toInt(), g[4].toInt(), g[5].toInt(), g[6].toInt())
    }
    val millis = g[7].takeIf { it.isNotEmpty() }?.padEnd(3, '0')?.take(3)?.toInt() ?: 0
    val offset = g[8].takeIf { it != "Z" }?.let { z ->
        val digits = z.substring(1).replace(":", "")
        (if (z[0] == '-') -1 else 1) * (digits.substring(0, 2).toInt() * 60 + digits.substring(2, 4).toInt()) * 60_000L
    } ?: 0L
    return calendar.timeInMillis + millis - offset
}
