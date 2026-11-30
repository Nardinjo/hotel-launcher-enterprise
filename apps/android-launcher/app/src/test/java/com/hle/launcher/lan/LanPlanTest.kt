package com.hle.launcher.lan

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LanPlanTest {
    @Test
    fun onlyHotelNetworkAddresses() {
        assertTrue(LanPlan.isPrivateIpv4("192.168.1.101"))
        assertTrue(LanPlan.isPrivateIpv4("10.0.0.7"))
        assertTrue(LanPlan.isPrivateIpv4("172.20.3.4"))
        assertFalse(LanPlan.isPrivateIpv4("172.32.0.1"))
        assertFalse(LanPlan.isPrivateIpv4("77.216.148.197"))
        assertFalse(LanPlan.isPrivateIpv4("192.168.1.256"))
        assertFalse(LanPlan.isPrivateIpv4("192.168.01.1"))
        assertFalse(LanPlan.isPrivateIpv4("192.168.1"))
    }

    @Test
    fun scansTheOtherAddressesOfTheNetwork() {
        val hosts = LanPlan.hostsToScan("192.168.1.107")
        assertEquals(253, hosts.size)
        assertEquals("192.168.1.1", hosts.first())
        assertEquals("192.168.1.254", hosts.last())
        assertFalse("192.168.1.107" in hosts)
        assertEquals(emptyList<String>(), LanPlan.hostsToScan("77.216.148.26"))
    }

    @Test
    fun readsTheOtherTv() {
        assertEquals(10, LanPlan.currentUser("10\n"))
        assertEquals(0, LanPlan.currentUser("cmd: Can't find service: activity"))
        assertEquals(1010299L, LanPlan.installedVersionCode("Package [com.hle.launcher] (1a2b):\n    versionCode=1010299 minSdk=24"))
        assertNull(LanPlan.installedVersionCode("Unable to find package: com.hle.launcher"))
        assertEquals(LanPlan.Action.INSTALL, LanPlan.action(null, 5))
        assertEquals(LanPlan.Action.UPDATE, LanPlan.action(4, 5))
        assertEquals(LanPlan.Action.KEEP, LanPlan.action(5, 5))
        assertEquals(LanPlan.Action.KEEP, LanPlan.action(6, 5))
        assertTrue("another key" in LanPlan.installError("Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package com.hle.launcher signatures do not match]"))
    }
}
