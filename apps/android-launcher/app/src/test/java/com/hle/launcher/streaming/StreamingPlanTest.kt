package com.hle.launcher.streaming

import com.hle.launcher.network.DeviceConfig
import org.junit.Assert.assertEquals
import org.junit.Test

class StreamingPlanTest {
    private val installed = listOf(
        InstalledApp("com.google.android.youtube.tv", "YouTube"),
        InstalledApp("antik.sk.tvklan", "TV Klan"),
        InstalledApp("com.android.tv.settings", "Settings"),
        InstalledApp("com.hle.launcher", "Hotel Launcher"),
        InstalledApp("com.iptv.player", "IPTV Player"),
        InstalledApp("com.vendor.service", "Service"),
    )

    @Test
    fun listsTheHotelsChoiceFirstThenTheRest() {
        val settings = DeviceConfig.Welcome.Streaming(
            apps = listOf(
                DeviceConfig.Welcome.StreamingApp("antik.sk.tvklan", "Klani Im"),
                DeviceConfig.Welcome.StreamingApp("com.netflix.ninja", "Netflix"),
                DeviceConfig.Welcome.StreamingApp("com.google.android.youtube.tv", ""),
            ),
            showOtherApps = true,
            hiddenPackages = listOf("com.vendor.service"),
        )
        val apps = StreamingPlan.apps(settings, installed, "com.hle.launcher")
        assertEquals(listOf("Klani Im", "YouTube", "IPTV Player"), apps.map { it.label })
    }

    @Test
    fun showsOnlyTheChoiceWhenAsked() {
        val settings = DeviceConfig.Welcome.Streaming(apps = listOf(DeviceConfig.Welcome.StreamingApp("com.google.android.youtube.tv", "")), showOtherApps = false)
        assertEquals(listOf("com.google.android.youtube.tv"), StreamingPlan.apps(settings, installed, "com.hle.launcher").map { it.packageName })
    }
}
