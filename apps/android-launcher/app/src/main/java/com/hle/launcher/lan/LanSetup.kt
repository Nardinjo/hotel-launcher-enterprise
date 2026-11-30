package com.hle.launcher.lan

import android.content.Context
import android.util.Log
import com.hle.launcher.BuildConfig
import com.hle.launcher.apps.LocalAdb
import com.hle.launcher.commands.LanAccess
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.LanReport
import dadb.AdbAuthException
import dadb.Dadb
import dadb.InstallResult
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

/**
 * Sets up other TVs on this TV's network from the web admin, as the laptop installer does: finds
 * TVs with network debugging on, then installs this launcher's own APK on one over adb, makes it
 * the home screen and lets it update itself. Someone at that TV presses OK when it asks to allow
 * this TV ("Allow USB debugging?"), and once more for its own updates.
 */
class LanSetup(
    context: Context,
    private val scope: CoroutineScope,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    private val localAdb: LocalAdb,
    private val localIp: () -> String?,
) : LanAccess {
    private val app = context.applicationContext
    private val busy = AtomicBoolean(false)

    /** Looks for adb on every address of this TV's /24 and reports what answers. */
    override suspend fun scan(): Int {
        val own = localIp()?.takeIf(LanPlan::isPrivateIpv4) ?: throw IOException("This TV is not on a hotel network (no 192.168, 10 or 172.16-31 address)")
        val limit = Semaphore(SCAN_PARALLEL)
        val found = withContext(Dispatchers.IO) {
            coroutineScope {
                LanPlan.hostsToScan(own).map { ip -> async { limit.withPermit { ip.takeIf { adbOpen(it) } } } }.awaitAll().filterNotNull()
            }
        }
        send(LanReport(scan = LanReport.Scan(own, found)))
        return found.size
    }

    /** Null when started; otherwise why not. Progress goes to the server as it happens. */
    override fun startInstall(ip: String): String? {
        if (!localAdb.supported) return "This TV runs an Android version older than 8 and cannot set up other TVs"
        if (ip == localIp()) return "That is this TV itself"
        if (!busy.compareAndSet(false, true)) return "This TV is already setting up another TV; wait until it is done"
        scope.launch {
            try {
                install(ip)
            } finally {
                busy.set(false)
            }
        }
        return null
    }

    private suspend fun install(ip: String) {
        step(ip, "connecting", null)
        try {
            withContext(Dispatchers.IO) {
                localAdb.connectTo(ip, ALLOW_TIMEOUT_MS).use { adb -> setUp(ip, adb) }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: AdbAuthException) {
            step(ip, "failed", "That TV did not allow this one. Try again and press OK on it when it asks 'Allow USB debugging?'")
        } catch (e: Exception) {
            Log.w(TAG, "Setting up $ip failed", e)
            step(ip, "failed", "Could not reach adb on that TV (${e.message ?: e.javaClass.simpleName}). Check that Network debugging is still on there")
        }
    }

    private suspend fun setUp(ip: String, adb: Dadb) {
        // The first command waits until someone allows this TV over there.
        step(ip, "waiting_allow", "On the TV at $ip: tick 'Always allow from this computer' and press OK")
        val user = LanPlan.currentUser(adb.shell("am get-current-user").output)
        val installed = LanPlan.installedVersionCode(adb.shell("dumpsys package ${LanPlan.PACKAGE}").output)
        when (LanPlan.action(installed, BuildConfig.VERSION_CODE.toLong())) {
            LanPlan.Action.KEEP -> step(ip, "installing", "Hotel Launcher ${BuildConfig.VERSION_NAME} or newer is already there")
            else -> {
                step(ip, "installing", "Installing Hotel Launcher ${BuildConfig.VERSION_NAME} (up to a minute)")
                val apk = File(app.applicationInfo.sourceDir)
                val result = adb.install(apk, "-r", "-g")
                if (result is InstallResult.Failure) {
                    step(ip, "failed", LanPlan.installError(result.reason))
                    return
                }
            }
        }
        step(ip, "finishing", "Making it the home screen")
        // Some TVs install for one user while another is on screen (seen on Changhong).
        adb.shell("pm install-existing --user $user ${LanPlan.PACKAGE}")
        val home = adb.shell("cmd package set-home-activity --user $user ${LanPlan.HOME_ACTIVITY}").allOutput
        if ("Success" !in home && home.isNotBlank()) adb.shell("cmd package set-home-activity ${LanPlan.HOME_ACTIVITY}")
        adb.shell("appops set ${LanPlan.PACKAGE} SYSTEM_ALERT_WINDOW allow")
        adb.shell("appops set ${LanPlan.PACKAGE} REQUEST_INSTALL_PACKAGES allow")
        adb.shell("settings put global adb_allowed_connection_time 0")
        adb.shell("am start --user $user -n ${LanPlan.HOME_ACTIVITY}")
        // Let the launcher start, then have it ask for its own key so it updates itself later.
        delay(START_WAIT_MS)
        adb.shell("am broadcast -a ${LanPlan.PACKAGE}.action.ALLOW_LOCAL_ADB -n ${LanPlan.PACKAGE}/.apps.AdbSetupReceiver")
        step(ip, "done", "Done. That TV now asks 'Allow USB debugging?' once more, for its own updates: tick 'Always allow' and press OK there too")
    }

    private fun adbOpen(ip: String): Boolean = try {
        Socket().use { it.connect(InetSocketAddress(ip, ADB_PORT), PROBE_TIMEOUT_MS) }
        true
    } catch (e: IOException) {
        false
    }

    private suspend fun step(ip: String, state: String, message: String?) {
        send(LanReport(install = LanReport.Install(ip, state, message)))
    }

    private suspend fun send(body: LanReport) {
        val c = credentials.current() ?: return
        try {
            val response = factory.platformApi(c.serverUrl).reportLan("Device ${c.deviceId}:${c.secret}", body)
            if (!response.isSuccessful) Log.w(TAG, "Network report failed with HTTP ${response.code()}")
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            Log.w(TAG, "Network report failed: ${e.message}")
        }
    }

    private companion object {
        const val TAG = "LanSetup"
        const val ADB_PORT = 5555
        const val PROBE_TIMEOUT_MS = 400
        const val SCAN_PARALLEL = 64
        /** Long enough to walk to the other TV and press OK. */
        const val ALLOW_TIMEOUT_MS = 3 * 60_000
        const val START_WAIT_MS = 4_000L
    }
}
