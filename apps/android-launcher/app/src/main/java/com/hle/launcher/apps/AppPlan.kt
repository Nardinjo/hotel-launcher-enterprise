package com.hle.launcher.apps

import com.hle.launcher.network.AppReport
import com.hle.launcher.network.DeviceConfig

/** An app as Android reports it installed on this TV. */
data class InstalledApp(val versionCode: Long, val versionName: String?)

/** What this TV must do to bring an app to the version its hotel rolls out. */
enum class InstallAction {
    /** Up to date, or the hotel only shows the app where it is installed. */
    NONE,

    /** Not installed yet, or an older version: a normal install or update. */
    INSTALL,

    /** A newer version is installed and the hotel rolled back: Android needs an uninstall first. */
    DOWNGRADE,
}

/** Install states as the server knows them. */
enum class AppState(val wire: String) {
    INSTALLED("installed"),
    PENDING("pending"),
    DOWNLOADING("downloading"),
    INSTALLING("installing"),
    FAILED("failed"),
    NEEDS_DEVICE_OWNER("needs_device_owner"),
    NOT_INSTALLED("not_installed"),
}

/** The last install attempt of a release that did not succeed. */
data class InstallFailure(val releaseId: String, val message: String, val attempts: Int, val atMillis: Long) {
    /** Retries back off from 5 minutes, doubling up to 6 hours, so a broken APK does not loop. */
    fun retryAtMillis(): Long = atMillis + minOf(RETRY_BASE_MS shl (attempts - 1).coerceIn(0, 7), RETRY_MAX_MS)

    private companion object {
        const val RETRY_BASE_MS = 5 * 60_000L
        const val RETRY_MAX_MS = 6 * 60 * 60_000L
    }
}

object AppPlan {
    fun actionFor(app: DeviceConfig.App, installed: InstalledApp?): InstallAction {
        val target = app.release?.versionCode ?: return InstallAction.NONE
        return when {
            installed == null || installed.versionCode < target -> InstallAction.INSTALL
            installed.versionCode > target -> InstallAction.DOWNGRADE
            else -> InstallAction.NONE
        }
    }

    /**
     * Which apps to install now, in home-screen order. When the TV cannot install silently
     * ([InstallRoute.NONE]) nothing is; failed releases wait for their retry time.
     */
    fun toInstall(
        apps: List<DeviceConfig.App>,
        installed: Map<String, InstalledApp>,
        canInstall: Boolean,
        failures: Map<String, InstallFailure>,
        nowMillis: Long,
    ): List<DeviceConfig.App> {
        if (!canInstall) return emptyList()
        return apps.filter { app ->
            val failure = failures[app.packageName]?.takeIf { it.releaseId == app.release?.id }
            actionFor(app, installed[app.packageName]) != InstallAction.NONE && (failure == null || nowMillis >= failure.retryAtMillis())
        }
    }

    /** One report entry per app of the hotel, from what is installed and what is in progress. */
    fun report(
        apps: List<DeviceConfig.App>,
        installed: Map<String, InstalledApp>,
        canInstall: Boolean,
        inProgress: Map<String, AppState>,
        failures: Map<String, InstallFailure>,
    ): AppReport = AppReport(
        apps.map { app ->
            val have = installed[app.packageName]
            val action = actionFor(app, have)
            val failure = failures[app.packageName]?.takeIf { it.releaseId == app.release?.id }
            val (state, error) = when {
                action == InstallAction.NONE -> (if (have != null) AppState.INSTALLED else AppState.NOT_INSTALLED) to null
                inProgress[app.packageName] != null -> inProgress.getValue(app.packageName) to null
                !canInstall -> AppState.NEEDS_DEVICE_OWNER to NEEDS_SETUP_MESSAGE
                failure != null -> AppState.FAILED to failure.message
                else -> AppState.PENDING to null
            }
            AppReport.Entry(app.packageName, have?.versionCode, have?.versionName, state.wire, error)
        },
    )

    /** Apps for the home screen row: those the hotel shows and this TV has, in the hotel's order. */
    fun homeApps(apps: List<DeviceConfig.App>, installed: Map<String, InstalledApp>, ownPackage: String): List<DeviceConfig.App> =
        apps.filter { it.showOnHome && it.packageName != ownPackage && installed.containsKey(it.packageName) }

    /** Lower-case hex, as the server sends checksums. */
    fun sha256Hex(digest: ByteArray): String = digest.joinToString("") { b -> HEX[(b.toInt() shr 4) and 0xf].toString() + HEX[b.toInt() and 0xf] }

    private const val HEX = "0123456789abcdef"

    /** Shown in the web admin; the wire state stays "needs_device_owner" for older servers. */
    const val NEEDS_SETUP_MESSAGE =
        "This TV cannot install by itself yet. Run the TV installer on it once (Network debugging on) and press OK on the TV when it asks, or make Hotel Launcher the device owner"
}
