package com.hle.launcher.streaming

import com.hle.launcher.network.DeviceConfig

/** An app installed on the TV that Android can open. */
data class InstalledApp(val packageName: String, val label: String)

/** Which installed apps the Streaming screen lists, decided without Android so it is unit-tested. */
object StreamingPlan {
    /** System screens guests should not land in from the hotel menu. */
    private val NEVER = setOf(
        "com.android.tv.settings",
        "com.android.settings",
        "com.google.android.tvlauncher",
        "com.google.android.apps.tv.launcherx",
        "com.android.vending",
        "com.google.android.leanbacklauncher",
    )

    /**
     * The hotel's chosen apps first, in its order and with its names, when installed; then, if the
     * hotel allows, every other installed app by name. Never this launcher, system settings or
     * hidden apps.
     */
    fun apps(settings: DeviceConfig.Welcome.Streaming, installed: List<InstalledApp>, ownPackage: String): List<InstalledApp> {
        val hidden = settings.hiddenPackages.toSet() + NEVER + ownPackage
        val byPackage = installed.filter { it.packageName !in hidden }.associateBy { it.packageName }
        val chosen = settings.apps.mapNotNull { a -> byPackage[a.packageName]?.let { InstalledApp(it.packageName, a.label.trim().ifEmpty { it.label }) } }
        if (!settings.showOtherApps) return chosen
        val taken = chosen.map { it.packageName }.toSet()
        return chosen + byPackage.values.filter { it.packageName !in taken }.sortedBy { it.label.lowercase() }
    }
}
