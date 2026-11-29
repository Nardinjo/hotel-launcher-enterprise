package com.hle.launcher.apps

/** How this TV installs an app without anyone pressing a button, best first. */
enum class InstallRoute {
    /** Hotel Launcher is the device owner: Android installs silently through PackageInstaller. */
    DEVICE_OWNER,

    /**
     * The TV has Network debugging on and once allowed Hotel Launcher's own adb key: the launcher
     * installs through adb on the TV itself, like the TV installer does from a laptop.
     */
    LOCAL_ADB,

    /** Android 12+ lets an app update itself without asking. Only for the launcher's own updates. */
    SELF_UPDATE,

    /** Nothing silent works on this TV yet. */
    NONE;

    val silent: Boolean get() = this != NONE

    companion object {
        fun choose(deviceOwner: Boolean, localAdb: Boolean, selfUpdate: Boolean, ownPackage: Boolean): InstallRoute = when {
            deviceOwner -> DEVICE_OWNER
            localAdb -> LOCAL_ADB
            ownPackage && selfUpdate -> SELF_UPDATE
            else -> NONE
        }
    }
}
