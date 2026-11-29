package com.hle.launcher.apps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class InstallRouteTest {
    private fun choose(owner: Boolean = false, adb: Boolean = false, self: Boolean = false, own: Boolean = false) =
        InstallRoute.choose(deviceOwner = owner, localAdb = adb, selfUpdate = self, ownPackage = own)

    @Test
    fun deviceOwnerWinsThenAdbOnTheTv() {
        assertEquals(InstallRoute.DEVICE_OWNER, choose(owner = true, adb = true, self = true, own = true))
        assertEquals(InstallRoute.LOCAL_ADB, choose(adb = true, self = true, own = true))
        assertEquals(InstallRoute.LOCAL_ADB, choose(adb = true))
    }

    @Test
    fun androidSelfUpdateIsOnlyForTheLaunchersOwnUpdate() {
        assertEquals(InstallRoute.SELF_UPDATE, choose(self = true, own = true))
        assertEquals(InstallRoute.NONE, choose(self = true, own = false))
    }

    @Test
    fun withoutAnyRouteNothingIsSilent() {
        assertEquals(InstallRoute.NONE, choose(own = true))
        assertFalse(InstallRoute.NONE.silent)
        assertTrue(InstallRoute.LOCAL_ADB.silent)
    }
}
