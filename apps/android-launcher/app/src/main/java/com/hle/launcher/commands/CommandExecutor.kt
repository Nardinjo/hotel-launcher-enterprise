package com.hle.launcher.commands

import com.hle.launcher.apps.LocalAdb
import com.hle.launcher.lan.LanPlan
import kotlinx.coroutines.delay

/** A command as the server sends it; the payload is already decoded to plain values. */
data class CommandRequest(val id: String, val type: String, val payload: Map<String, Any?>)

/** What the TV answers. `code` names why a command failed, e.g. NOT_DEVICE_OWNER. */
data class CommandResult(val succeeded: Boolean, val message: String, val code: String? = null) {
    /** Work that must happen only after the answer has been sent, such as a restart. */
    var afterAnswer: (() -> Unit)? = null
        internal set

    companion object {
        fun ok(message: String) = CommandResult(true, message)
        fun fail(code: String, message: String) = CommandResult(false, message, code)
    }
}

/** How the launcher is provisioned, which decides what it may do to the TV. */
enum class ManagementMode(val wire: String) { DEVICE_OWNER("device_owner"), DEVICE_ADMIN("device_admin"), STANDARD("standard") }

/** The TV operations commands need. Implemented with Android APIs; faked in tests. */
interface DeviceControls {
    fun managementMode(): ManagementMode
    /** False when the TV fixes the volume itself, e.g. audio over HDMI-CEC. */
    fun isVolumeAdjustable(): Boolean
    fun setVolumePercent(percent: Int): Int
    fun setMuted(muted: Boolean)
    fun isAppInstalled(packageName: String): Boolean
    /** True when the app has a launchable TV or phone entry point and was started. */
    fun launchApp(packageName: String): Boolean
    /** Whether Android lets the launcher open a screen right now (see [CommandExecutor.goHome]). */
    fun mayOpenScreens(): Boolean = true
    /** Opens the app through adb on the TV itself: false when this TV does not allow it, null when the app has no screen. */
    suspend fun launchAppThroughAdb(packageName: String): Boolean? = false
    /** Asks Android to bring the home screen up. Android may refuse silently, see [launcherInFront]. */
    fun goHome()
    /** Whether one of the launcher's own screens is in front now. */
    fun launcherInFront(): Boolean = true
    /** Brings the home screen up through adb on the TV itself; false when this TV does not allow it. */
    suspend fun goHomeThroughAdb(): Boolean = false
    fun screenOff()
    fun screenOn()
    /** Called after the answer is sent, so the server hears back before the TV goes down. */
    fun reboot()
    fun clearAppData(packageName: String): Boolean
    fun ownPackageName(): String
}

/** Whether the TV lets the launcher install by itself through adb on the TV ([LocalAdb]). */
interface SelfUpdateAccess {
    fun status(): LocalAdb.Status
    /** Makes the TV ask "Allow USB debugging?" for the launcher's key; returns at once. */
    fun requestPermission()
}

/** Setting up other TVs on this TV's network ([com.hle.launcher.lan.LanSetup]). */
interface LanAccess {
    /** Scans and reports the TVs found; returns how many. */
    suspend fun scan(): Int
    /** Starts installing on [ip]; null when started, otherwise why not. */
    fun startInstall(ip: String): String?
}

/** Validates and runs remote commands. Runs on a background thread. */
class CommandExecutor(
    private val controls: DeviceControls,
    private val selfUpdates: SelfUpdateAccess? = null,
    private val lan: LanAccess? = null,
    private val reloadConfig: suspend () -> Unit,
) {
    suspend fun execute(request: CommandRequest): CommandResult =
        runCatching { dispatch(request) }.getOrElse { e ->
            CommandResult.fail(if (e is SecurityException) "PERMISSION_DENIED" else "ERROR", e.message ?: e.javaClass.simpleName)
        }

    private suspend fun dispatch(r: CommandRequest): CommandResult = when (r.type) {
        "reload_config" -> {
            reloadConfig()
            CommandResult.ok("Settings reloaded")
        }
        "go_home" -> goHome()
        "set_volume" -> {
            val level = (r.payload["level"] as? Number)?.toInt()
            when {
                level == null || level !in 0..100 -> CommandResult.fail("INVALID_PAYLOAD", "level must be 0-100")
                !controls.isVolumeAdjustable() -> CommandResult.fail("VOLUME_FIXED", "This TV controls its volume itself")
                else -> CommandResult.ok("Volume set to ${controls.setVolumePercent(level)}%")
            }
        }
        "mute", "unmute" -> {
            if (!controls.isVolumeAdjustable()) {
                CommandResult.fail("VOLUME_FIXED", "This TV controls its volume itself")
            } else {
                controls.setMuted(r.type == "mute")
                CommandResult.ok(if (r.type == "mute") "Muted" else "Unmuted")
            }
        }
        "launch_app" -> withPackage(r) { pkg ->
            when {
                !controls.isAppInstalled(pkg) -> CommandResult.fail("APP_NOT_INSTALLED", "$pkg is not installed")
                controls.mayOpenScreens() ->
                    if (controls.launchApp(pkg)) CommandResult.ok("Opened $pkg") else CommandResult.fail("NOT_LAUNCHABLE", "$pkg has no screen to open")
                // Android would ignore the request without a word: go through adb on the TV instead.
                else -> when (controls.launchAppThroughAdb(pkg)) {
                    true -> CommandResult.ok("Opened $pkg")
                    null -> CommandResult.fail("NOT_LAUNCHABLE", "$pkg has no screen to open")
                    false -> CommandResult.fail("BLOCKED_BY_TV", OPEN_BLOCKED)
                }
            }
        }
        "screen_off" ->
            if (controls.managementMode() == ManagementMode.STANDARD) {
                CommandResult.fail("NOT_DEVICE_ADMIN", "The launcher is not a device admin on this TV")
            } else {
                controls.screenOff()
                CommandResult.ok("Screen off")
            }
        "screen_on" -> {
            controls.screenOn()
            CommandResult.ok("Screen on")
        }
        "reboot" ->
            if (controls.managementMode() != ManagementMode.DEVICE_OWNER) {
                CommandResult.fail("NOT_DEVICE_OWNER", "Restarting needs the launcher to be the device owner")
            } else {
                CommandResult.ok("Restarting").also { it.afterAnswer = controls::reboot }
            }
        "clear_app_data" -> withPackage(r) { pkg ->
            when {
                controls.managementMode() != ManagementMode.DEVICE_OWNER ->
                    CommandResult.fail("NOT_DEVICE_OWNER", "Clearing app data needs the launcher to be the device owner")
                pkg == controls.ownPackageName() -> CommandResult.fail("INVALID_PAYLOAD", "The launcher cannot clear its own data")
                !controls.isAppInstalled(pkg) -> CommandResult.fail("APP_NOT_INSTALLED", "$pkg is not installed")
                !controls.clearAppData(pkg) -> CommandResult.fail("NOT_SUPPORTED", "This Android version cannot clear app data remotely")
                else -> CommandResult.ok("Cleared data of $pkg")
            }
        }
        "allow_self_updates" -> allowSelfUpdates()
        "lan_scan" -> lanScan()
        "lan_install" -> lanInstall(r)
        else -> CommandResult.fail("UNSUPPORTED", "This launcher version does not know ${r.type}")
    }

    /**
     * Android 10+ ignores, without any error, an app that opens a screen from the background unless
     * it is the TV's home app, the device owner or may "display over other apps". Which of these a
     * TV has differs from model to model, so check the home screen really came up, try adb on the
     * TV itself next, and otherwise say why instead of reporting a success that did not happen.
     */
    private suspend fun goHome(): CommandResult {
        controls.goHome()
        if (awaitLauncherInFront()) return CommandResult.ok("Home screen shown")
        if (controls.goHomeThroughAdb() && awaitLauncherInFront()) return CommandResult.ok("Home screen shown")
        return CommandResult.fail("BLOCKED_BY_TV", HOME_BLOCKED)
    }

    private suspend fun awaitLauncherInFront(): Boolean {
        repeat(HOME_POLLS) {
            if (controls.launcherInFront()) return true
            delay(HOME_POLL_MS)
        }
        return controls.launcherInFront()
    }

    private suspend fun lanScan(): CommandResult {
        val access = lan ?: return CommandResult.fail("UNSUPPORTED", "This launcher version cannot find other TVs")
        val found = access.scan()
        return CommandResult.ok(if (found == 1) "Found 1 TV with network debugging on" else "Found $found TVs with network debugging on")
    }

    private fun lanInstall(r: CommandRequest): CommandResult {
        val access = lan ?: return CommandResult.fail("UNSUPPORTED", "This launcher version cannot set up other TVs")
        val ip = r.payload["ip"] as? String
        if (ip == null || !LanPlan.isPrivateIpv4(ip)) return CommandResult.fail("INVALID_PAYLOAD", "ip must be an address on the hotel network")
        val problem = access.startInstall(ip) ?: return CommandResult.ok("Setting up the TV at $ip. Someone there presses OK when it asks")
        return CommandResult.fail("NOT_STARTED", problem)
    }

    /**
     * Asks the TV to allow the launcher's adb key, and waits a little for someone to press OK.
     * The server waits about 20 seconds for an answer, so a TV still asking answers with a hint.
     */
    private suspend fun allowSelfUpdates(): CommandResult {
        val access = selfUpdates ?: return CommandResult.fail("UNSUPPORTED", "This launcher version cannot update itself")
        if (controls.managementMode() == ManagementMode.DEVICE_OWNER) return CommandResult.ok("Hotel Launcher is the device owner: this TV already updates by itself")
        when (access.status()) {
            LocalAdb.Status.ALLOWED -> return CommandResult.ok("This TV already installs updates by itself")
            LocalAdb.Status.UNSUPPORTED -> return CommandResult.fail("NOT_SUPPORTED", "This TV runs an Android version older than 8; update it with the TV installer")
            LocalAdb.Status.WAITING, LocalAdb.Status.NOT_ALLOWED -> Unit
        }
        access.requestPermission()
        repeat(ALLOW_POLLS) {
            delay(ALLOW_POLL_MS)
            when (access.status()) {
                LocalAdb.Status.ALLOWED -> return CommandResult.ok("Allowed: launcher updates and apps now install on this TV by themselves")
                LocalAdb.Status.WAITING -> Unit
                else -> return CommandResult.fail(
                    "NOT_ALLOWED",
                    "The TV did not allow it. Check that Network debugging is on in the TV's Developer options, then try again and press OK on the TV",
                )
            }
        }
        return CommandResult.ok("The TV is asking 'Allow USB debugging?'. Tick 'Always allow' and press OK with the remote within 2 minutes")
    }

    private inline fun withPackage(r: CommandRequest, block: (String) -> CommandResult): CommandResult {
        val pkg = r.payload["packageName"] as? String
        return if (pkg.isNullOrBlank() || !PACKAGE.matches(pkg)) CommandResult.fail("INVALID_PAYLOAD", "packageName is missing or invalid") else block(pkg)
    }

    private companion object {
        const val HOME_POLLS = 12
        const val HOME_POLL_MS = 250L
        const val HOME_BLOCKED =
            "This TV did not let Hotel Launcher come to the front. Make Hotel Launcher the TV's home app, or send 'Allow self-updates' once and press OK on the TV, then try again"
        const val OPEN_BLOCKED =
            "This TV does not let Hotel Launcher open apps while another app is on screen. Make Hotel Launcher the TV's home app, or send 'Allow self-updates' once and press OK on the TV, then try again"
        const val ALLOW_POLLS = 14
        const val ALLOW_POLL_MS = 1_000L
        val PACKAGE = Regex("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$")
    }
}
