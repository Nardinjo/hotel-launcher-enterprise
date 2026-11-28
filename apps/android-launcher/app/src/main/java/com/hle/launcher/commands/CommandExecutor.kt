package com.hle.launcher.commands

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
    fun goHome()
    fun screenOff()
    fun screenOn()
    /** Called after the answer is sent, so the server hears back before the TV goes down. */
    fun reboot()
    fun clearAppData(packageName: String): Boolean
    fun ownPackageName(): String
}

/** Validates and runs remote commands. Runs on a background thread. */
class CommandExecutor(
    private val controls: DeviceControls,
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
        "go_home" -> {
            controls.goHome()
            CommandResult.ok("Home screen shown")
        }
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
                !controls.launchApp(pkg) -> CommandResult.fail("NOT_LAUNCHABLE", "$pkg has no screen to open")
                else -> CommandResult.ok("Opened $pkg")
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
        else -> CommandResult.fail("UNSUPPORTED", "This launcher version does not know ${r.type}")
    }

    private inline fun withPackage(r: CommandRequest, block: (String) -> CommandResult): CommandResult {
        val pkg = r.payload["packageName"] as? String
        return if (pkg.isNullOrBlank() || !PACKAGE.matches(pkg)) CommandResult.fail("INVALID_PAYLOAD", "packageName is missing or invalid") else block(pkg)
    }

    private companion object {
        val PACKAGE = Regex("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$")
    }
}
