package com.hle.launcher.cast

import com.hle.launcher.network.DeviceConfig

/** Decisions behind the "Cast to this TV" screen, free of Android so they are unit-tested. */
object CastPlan {
    /** The name phones list this TV under: the TV's own device name, else its model. */
    fun tvName(deviceName: String?, model: String): String = deviceName?.trim()?.takeIf { it.isNotEmpty() } ?: model.trim()

    /** The Wi-Fi step: shown when the hotel has a guest Wi-Fi on its welcome screen. */
    fun wifiStep(welcome: DeviceConfig.Welcome): DeviceConfig.Welcome.Wifi? = welcome.wifi?.takeIf { it.ssid.isNotBlank() }

    /** The text of the Wi-Fi step when there is no QR code: the network and password written out. */
    fun wifiDetails(wifi: DeviceConfig.Welcome.Wifi, network: String, password: String): String =
        listOfNotNull("$network: ${wifi.ssid}", wifi.password.takeIf { it.isNotEmpty() }?.let { "$password: $it" }).joinToString("   ·   ")
}
