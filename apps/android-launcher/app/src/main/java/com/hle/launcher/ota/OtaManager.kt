package com.hle.launcher.ota

import android.content.Context
import android.os.Build
import android.util.Log
import com.hle.launcher.apps.ApkDownloader
import com.hle.launcher.apps.AppPlan
import com.hle.launcher.apps.InstallFailure
import com.hle.launcher.apps.InstallRoute
import com.hle.launcher.apps.LocalAdb
import com.hle.launcher.apps.PackageGateway
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.OtaReport
import java.io.File
import java.io.IOException
import java.util.Calendar
import java.util.TimeZone
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Updates the launcher itself when a campaign offers a newer build: inside the hotel's window,
 * only while the home screen is showing, and only by a route Android installs silently on: device
 * owner, adb on the TV itself, or a self-update on Android 12+ (see [InstallRoute]).
 * Installing replaces this process; the new launcher reports "updated" when it starts.
 */
class OtaManager(
    context: Context,
    private val scope: CoroutineScope,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    private val config: Flow<DeviceConfig?>,
    private val homeVisible: StateFlow<Boolean>,
    private val ownVersionCode: Int,
    private val localAdb: LocalAdb,
    private val deviceOwner: () -> Boolean,
) {
    private val app = context.applicationContext
    private val packages = PackageGateway(app, localAdb)
    private val downloader = ApkDownloader(credentials, factory, File(app.filesDir, "ota"))
    private val mutex = Mutex()
    private var current: Pair<DeviceConfig.Ota?, String?> = null to null
    private var failure: InstallFailure? = null
    /** Android 12+ asked for a confirmation instead of updating silently; not tried again until restart. */
    private var selfUpdateRefused = false
    /** The last state reported per campaign, so reports are sent once per change. */
    private val reported = mutableMapOf<String, String>()

    fun start() {
        scope.launch {
            config.combine(homeVisible) { c, _ -> c?.ota to c?.hotel?.timezone }.distinctUntilChanged().collect { next ->
                mutex.withLock { current = next }
                check()
            }
        }
        // The window opens and closes with the clock, so look again every minute.
        scope.launch {
            while (true) {
                delay(CHECK_INTERVAL_MS)
                check()
            }
        }
    }

    private suspend fun check(): Unit = mutex.withLock {
        val (ota, timezone) = current
        val now = Calendar.getInstance(timezone?.let { TimeZone.getTimeZone(it) } ?: TimeZone.getDefault())
        val route = InstallRoute.choose(
            deviceOwner = runCatching(deviceOwner).getOrDefault(false),
            localAdb = localAdb.allowed,
            selfUpdate = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !selfUpdateRefused,
            ownPackage = true,
        )
        val step = OtaPlan.next(
            ota = ota,
            ownVersionCode = ownVersionCode,
            canInstall = route.silent,
            nowMinutes = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE),
            homeVisible = homeVisible.value,
            retryAtMillis = failure?.takeIf { it.releaseId == ota?.build?.id }?.retryAtMillis(),
            nowMillis = System.currentTimeMillis(),
        )
        when (step) {
            OtaStep.None -> Unit
            // Say why, so the dashboard does not just show "Waiting".
            is OtaStep.Wait -> report(ota!!, "waiting", "Waiting: ${step.reason}")
            OtaStep.Prompt -> install(ota!!, null)
            OtaStep.ReportUpdated -> report(ota!!, "updated", null)
            // The wire state keeps its old name; the message says what to do now.
            OtaStep.NeedsSetup -> report(ota!!, "needs_device_owner", AppPlan.NEEDS_SETUP_MESSAGE)
            OtaStep.Install -> install(ota!!, route)
        }
    }

    /** Installs by [route], or with null asks on the TV: Android shows its Install screen. */
    private suspend fun install(ota: DeviceConfig.Ota, route: InstallRoute?) {
        val error = try {
            report(ota, "downloading", null)
            val apk = downloader.download(ota.build)
            if (apk == null) {
                "Could not download launcher ${ota.build.versionName}"
            } else {
                report(ota, "installing", if (route == null) PROMPT_MESSAGE else null)
                // On success Android stops this process to replace it, so this rarely returns.
                val result = if (route == null) packages.installWithPrompt(apk, app.packageName) else packages.install(apk, app.packageName, route)
                apk.delete()
                if (!result.ok && route == InstallRoute.SELF_UPDATE && result.message == AppPlan.NEEDS_SETUP_MESSAGE) {
                    // This TV wants someone to confirm: say what it needs instead of counting a failure.
                    selfUpdateRefused = true
                    report(ota, "needs_device_owner", AppPlan.NEEDS_SETUP_MESSAGE)
                    downloader.clear()
                    return
                }
                if (result.ok) null else result.message ?: "Android refused the update"
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Launcher update failed", e)
            e.message ?: e.javaClass.simpleName
        }
        if (error != null) {
            val previous = failure?.takeIf { it.releaseId == ota.build.id }
            failure = InstallFailure(ota.build.id, error, (previous?.attempts ?: 0) + 1, System.currentTimeMillis())
            report(ota, "failed", error)
            downloader.clear()
        }
    }

    private suspend fun report(ota: DeviceConfig.Ota, state: String, error: String?) {
        val key = "$state:${error.orEmpty()}"
        if (reported[ota.campaignId] == key) return
        val c = credentials.current() ?: return
        try {
            val response = factory.platformApi(c.serverUrl).reportOta("Device ${c.deviceId}:${c.secret}", OtaReport(ota.campaignId, state, error))
            if (response.isSuccessful) reported[ota.campaignId] = key else Log.w(TAG, "Update report failed with HTTP ${response.code()}")
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            Log.w(TAG, "Update report failed: ${e.message}")
        }
    }

    private companion object {
        const val TAG = "Ota"
        const val CHECK_INTERVAL_MS = 60_000L
        const val PROMPT_MESSAGE = "Asking on the TV: press Install with the remote"

    }
}
