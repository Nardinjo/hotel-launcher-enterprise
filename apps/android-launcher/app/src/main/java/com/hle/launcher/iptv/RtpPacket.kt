package com.hle.launcher.iptv

/** RTP (RFC 3550) framing, as multicast IPTV headends wrap MPEG-TS in it. */
object RtpPacket {
    private const val HEADER = 12

    /**
     * Where the payload of an RTP packet starts and ends (exclusive), skipping CSRCs, the header
     * extension and padding; null when the bytes are not an RTP version 2 packet.
     */
    fun payload(data: ByteArray, length: Int): IntRange? {
        if (length < HEADER) return null
        val first = data[0].toInt() and 0xFF
        if (first ushr 6 != 2) return null
        var start = HEADER + 4 * (first and 0x0F)
        if (first and 0x10 != 0) {
            if (start + 4 > length) return null
            val words = ((data[start + 2].toInt() and 0xFF) shl 8) or (data[start + 3].toInt() and 0xFF)
            start += 4 + 4 * words
        }
        val end = if (first and 0x20 != 0) length - (data[length - 1].toInt() and 0xFF) else length
        return if (start in 0..end && end <= length) start until end else null
    }
}
