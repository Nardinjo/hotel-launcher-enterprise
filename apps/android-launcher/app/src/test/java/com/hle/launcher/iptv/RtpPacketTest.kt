package com.hle.launcher.iptv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RtpPacketTest {
    private fun packet(first: Int, body: ByteArray): ByteArray = byteArrayOf(first.toByte(), 33, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0) + body

    @Test
    fun findsThePayloadOfAPlainPacket() {
        val p = packet(0x80, ByteArray(188) { 0x47 })
        assertEquals(12 until 200, RtpPacket.payload(p, p.size))
    }

    @Test
    fun skipsCsrcsExtensionAndPadding() {
        // Two CSRCs (8 bytes), an extension of one word (4 + 4 bytes) and 3 bytes of padding.
        val csrc = ByteArray(8)
        val extension = byteArrayOf(0x10, 0, 0, 1, 9, 9, 9, 9)
        val payload = ByteArray(188) { 0x47 }
        val padding = byteArrayOf(0, 0, 3)
        val p = packet(0x80 or 0x20 or 0x10 or 2, csrc + extension + payload + padding)
        val range = RtpPacket.payload(p, p.size)!!
        assertEquals(12 + 8 + 8, range.first)
        assertEquals(188, range.last - range.first + 1)
    }

    @Test
    fun rejectsWhatIsNotRtp() {
        assertNull(RtpPacket.payload(ByteArray(8), 8))
        val ts = ByteArray(188) { 0x47 }
        assertNull(RtpPacket.payload(ts, ts.size))
        val truncated = packet(0x80 or 0x10, ByteArray(2))
        assertNull(RtpPacket.payload(truncated, truncated.size))
        val badPadding = packet(0x80 or 0x20, byteArrayOf(0, 100))
        assertNull(RtpPacket.payload(badPadding, badPadding.size))
    }
}
