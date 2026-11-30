package com.hle.launcher.lan

/** Decisions for setting up other TVs on this TV's network; free of Android so they are unit tested. */
object LanPlan {
    /** 192.168.x.x, 10.x.x.x and 172.16-31.x.x: a hotel's own network, never the internet. */
    fun isPrivateIpv4(ip: String): Boolean {
        val parts = ip.split('.')
        if (parts.size != 4) return false
        val n = parts.map { p -> p.toIntOrNull()?.takeIf { it in 0..255 && p == it.toString() } ?: return false }
        return n[0] == 10 || (n[0] == 172 && n[1] in 16..31) || (n[0] == 192 && n[1] == 168)
    }

    /** The other addresses of this TV's /24, as on almost every hotel network. */
    fun hostsToScan(ownIp: String): List<String> {
        if (!isPrivateIpv4(ownIp)) return emptyList()
        val prefix = ownIp.substringBeforeLast('.')
        return (1..254).map { "$prefix.$it" }.filter { it != ownIp }
    }

    /** `am get-current-user` prints the user on screen; 0 when it says nothing useful. */
    fun currentUser(output: String): Int = output.trim().lines().firstOrNull()?.trim()?.toIntOrNull() ?: 0

    /** versionCode of Hotel Launcher from `dumpsys package`, or null when it is not installed. */
    fun installedVersionCode(dumpsys: String): Long? =
        if ("Package [$PACKAGE]" !in dumpsys) null else Regex("versionCode=(\\d+)").find(dumpsys)?.groupValues?.get(1)?.toLongOrNull()

    /** What to do on the other TV, given its launcher version and this one's. */
    fun action(installed: Long?, own: Long): Action = when {
        installed == null -> Action.INSTALL
        installed < own -> Action.UPDATE
        else -> Action.KEEP
    }

    /** A plain reason for a failed `pm install`, for staff. */
    fun installError(output: String): String = when {
        "INSTALL_FAILED_UPDATE_INCOMPATIBLE" in output || "signatures do not match" in output ->
            "That TV has a Hotel Launcher signed with another key (a test build). Remove it there under Settings > Apps, then try again"
        "INSTALL_FAILED_INSUFFICIENT_STORAGE" in output -> "That TV is out of storage"
        "INSTALL_FAILED_OLDER_SDK" in output -> "That TV's Android version is too old for Hotel Launcher"
        else -> "Android on that TV refused the install: ${output.trim().take(200)}"
    }

    enum class Action { INSTALL, UPDATE, KEEP }

    const val PACKAGE = "com.hle.launcher"
    const val HOME_ACTIVITY = "$PACKAGE/.launcher.LauncherActivity"
}
