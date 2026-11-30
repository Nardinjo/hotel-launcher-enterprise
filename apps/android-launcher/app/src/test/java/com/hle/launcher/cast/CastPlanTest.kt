package com.hle.launcher.cast

import com.hle.launcher.network.DeviceConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CastPlanTest {
    private val wifi = DeviceConfig.Welcome.Wifi(ssid = "Aurora-Guest", password = "sunset2026", qrPayload = "WIFI:T:WPA;S:Aurora-Guest;P:sunset2026;;")

    @Test
    fun namesTheTvAsPhonesListIt() {
        assertEquals("Room 214 TV", CastPlan.tvName(" Room 214 TV ", "BRAVIA 4K"))
        assertEquals("BRAVIA 4K", CastPlan.tvName("", "BRAVIA 4K"))
        assertEquals("BRAVIA 4K", CastPlan.tvName(null, "BRAVIA 4K"))
    }

    @Test
    fun joinsTheWifiFirstWhenTheHotelHasOne() {
        assertEquals(wifi, CastPlan.wifiStep(DeviceConfig.Welcome(wifi = wifi)))
        assertNull(CastPlan.wifiStep(DeviceConfig.Welcome()))
        assertNull(CastPlan.wifiStep(DeviceConfig.Welcome(wifi = wifi.copy(ssid = " "))))
    }

    @Test
    fun writesTheNetworkOutWithoutAQrCode() {
        assertEquals("Network: Aurora-Guest   ·   Password: sunset2026", CastPlan.wifiDetails(wifi, "Network", "Password"))
        assertEquals("Network: Open", CastPlan.wifiDetails(wifi.copy(ssid = "Open", password = ""), "Network", "Password"))
    }
}
