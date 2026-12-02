package com.hle.launcher.fleet

import java.net.InetAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkSnapshotTest {
    private fun addr(vararg ips: String) = ips.map { InetAddress.getByName(it) }

    @Test
    fun `takes the IPv4 address on the hotel network`() {
        assertEquals("192.168.1.77", NetworkSnapshot.ipv4(addr("fe80::1", "192.168.1.77")))
        assertNull(NetworkSnapshot.ipv4(addr("fe80::1", "169.254.10.2", "127.0.0.1")))
        assertNull(NetworkSnapshot.ipv4(emptyList()))
    }

    @Test
    fun `a new address from the router is a move`() {
        val before = NetworkSnapshot("100", "192.168.1.40")
        assertTrue(NetworkSnapshot.isMove(before, NetworkSnapshot("100", "192.168.1.77")))
        assertTrue(NetworkSnapshot.isMove(before, NetworkSnapshot("101", "192.168.1.40")))
    }

    @Test
    fun `coming back after losing the network is a move, losing it is not`() {
        val on = NetworkSnapshot("100", "192.168.1.40")
        assertFalse(NetworkSnapshot.isMove(on, NetworkSnapshot.NONE))
        assertTrue(NetworkSnapshot.isMove(NetworkSnapshot.NONE, on))
        assertFalse(NetworkSnapshot.isMove(on, on))
        assertFalse(NetworkSnapshot.isMove(on, NetworkSnapshot("100", null)))
    }
}
