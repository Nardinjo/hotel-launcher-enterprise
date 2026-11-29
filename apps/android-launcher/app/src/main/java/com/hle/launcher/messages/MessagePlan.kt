package com.hle.launcher.messages

import com.hle.launcher.network.DeviceConfig.Message
import java.text.ParseException
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** The rules for what the TV shows of the hotel's messages. Pure, so it is unit-tested. */
object MessagePlan {
    const val EMERGENCY = "emergency"

    /** Milliseconds since the epoch for the server's ISO-8601 UTC times, with or without milliseconds. */
    fun parseIso(value: String): Long? {
        for (pattern in PATTERNS) {
            val format = SimpleDateFormat(pattern, Locale.ROOT).apply { timeZone = TimeZone.getTimeZone("UTC"); isLenient = false }
            try {
                return format.parse(value)?.time
            } catch (e: ParseException) {
                // Try the next pattern.
            }
        }
        return null
    }

    /** Messages not yet expired on this TV's clock, with the ones the guest read here marked read. */
    fun visible(messages: List<Message>, readHere: Set<String>, nowMillis: Long): List<Message> =
        messages
            .filter { m -> parseIso(m.expiresAt)?.let { it > nowMillis } ?: true }
            .map { if (!it.read && it.id in readHere) it.copy(read = true) else it }

    /** The emergency broadcast to show, if any: the newest one. */
    fun emergency(visible: List<Message>): Message? = visible.firstOrNull { it.kind == EMERGENCY }

    /** Messages for the inbox; emergencies have their own screen. */
    fun inbox(visible: List<Message>): List<Message> = visible.filter { it.kind != EMERGENCY }

    fun unreadCount(visible: List<Message>): Int = inbox(visible).count { !it.read }

    /** The newest unread message not yet shown on its own, to open when the guest is on the home screen. */
    fun nextPopup(visible: List<Message>, alreadyShown: Set<String>): Message? =
        inbox(visible).firstOrNull { !it.read && it.id !in alreadyShown }

    private val PATTERNS = listOf("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", "yyyy-MM-dd'T'HH:mm:ss'Z'")
}
