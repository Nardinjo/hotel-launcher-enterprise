package com.hle.launcher.ota

import android.content.Context
import android.util.Log
import com.hle.launcher.apps.ApkDownloader
import com.hle.launcher.apps.AppPlan
import com.hle.launcher.apps.InstallFailure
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
 * only while the home screen is showing, and only as device owner (Android updates silently then).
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
    private val deviceOwner: () -> Boolean,
) {
    private val app = context.applicationContext
    private val packages = PackageGateway(app)
    private val downloader = ApkDownloader(credentials, factory, File(app.filesDir, "ota"))
    private val mutex = Mutex()
    private var current: Pair<DeviceConfig.Ota?, String?> = null to null
    private var failure: InstallFailure? = null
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
        val step = OtaPlan.next(
            ota = ota,
            ownVersionCode = ownVersionCode,
            deviceOwner = runCatching(deviceOwner).getOrDefault(false),
            nowMinutes = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE),
            homeVisible = homeVisible.value,
            retryAtMillis = failure?.takeIf { it.releaseId == ota?.build?.id }?.retryAtMillis(),
            nowMillis = System.currentTimeMillis(),
        )
        when (step) {
            OtaStep.None, is OtaStep.Wait -> Unit
            OtaStep.ReportUpdated -> report(ota!!, "updated", null)
            OtaStep.NeedsDeviceOwner -> report(ota!!, "needs_device_owner", AppPlan.NEEDS_OWNER_MESSAGE)
            OtaStep.Install -> install(ota!!)
        }
    }

    private suspend fun install(ota: DeviceConfig.Ota) {
        val error = try {
            report(ota, "downloading", null)
            val apk = downloader.download(ota.build)
            if (apk == null) {
                "Could not download launcher ${ota.build.versionName}"
            } else {
                report(ota, "installing", null)
                // On success Android stops this process to replace it, so this rarely returns.
                val result = packages.install(apk, app.packageName)
                apk.delete()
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
    }
}
