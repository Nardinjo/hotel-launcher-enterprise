package com.hle.launcher.apps

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import com.hle.launcher.HotelLauncherApp
import com.hle.launcher.home.HomeKeeper
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The outcome of an install or uninstall as PackageInstaller reports it. */
data class PackageResult(val ok: Boolean, val message: String?)

/**
 * Installs and removes apps by the [InstallRoute] the TV allows: PackageInstaller as device owner
 * (or for the launcher's own update on Android 12+), or adb on the TV itself. When PackageInstaller
 * wants someone to confirm, which a guest TV cannot do, the session is abandoned and reported.
 */
class PackageGateway(context: Context, private val localAdb: LocalAdb) {
    private val app = context.applicationContext
    private val pm = app.packageManager
    private val installer = pm.packageInstaller

    /** Installed version of each of `packages` that is on the TV. */
    fun installed(packages: Collection<String>): Map<String, InstalledApp> = packages.mapNotNull { name ->
        try {
            @Suppress("DEPRECATION")
            val info = pm.getPackageInfo(name, 0)
            // The server tracks the 32-bit versionCode, the low half of the long version code.
            name to InstalledApp(PackageInfoCompat.getLongVersionCode(info) and 0x7fffffffL, info.versionName)
        } catch (missing: PackageManager.NameNotFoundException) {
            null
        }
    }.toMap()

    suspend fun install(apk: File, packageName: String, route: InstallRoute): PackageResult = when (route) {
        InstallRoute.LOCAL_ADB -> localAdb.install(apk)
        InstallRoute.NONE -> PackageResult(false, AppPlan.NEEDS_SETUP_MESSAGE)
        InstallRoute.DEVICE_OWNER, InstallRoute.SELF_UPDATE -> sessionInstall(apk, packageName)
    }

    /**
     * Installs with Android's own Install screen on the TV, for when nothing silent works. Someone
     * presses Install with the remote; the TV may first ask to allow Hotel Launcher to install apps.
     */
    suspend fun installWithPrompt(apk: File, packageName: String): PackageResult = sessionInstall(apk, packageName, prompt = true)

    private suspend fun sessionInstall(apk: File, packageName: String, prompt: Boolean = false): PackageResult {
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(packageName)
            setSize(apk.length())
            if (!prompt && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val sessionId = withContext(Dispatchers.IO) {
            val id = installer.createSession(params)
            try {
                installer.openSession(id).use { session ->
                    apk.inputStream().use { input ->
                        session.openWrite("base.apk", 0, apk.length()).use { out ->
                            input.copyTo(out)
                            session.fsync(out)
                        }
                    }
                }
            } catch (e: Exception) {
                runCatching { installer.abandonSession(id) }
                throw e
            }
            id
        }
        return await(prompt) { sender -> installer.openSession(sessionId).use { it.commit(sender) } }
            .also { if (!it.ok) runCatching { installer.abandonSession(sessionId) } }
    }

    /** Removes an app; needed before installing an older version. App data is lost. */
    suspend fun uninstall(packageName: String, route: InstallRoute): PackageResult =
        if (route == InstallRoute.LOCAL_ADB) localAdb.uninstall(packageName) else await { sender -> installer.uninstall(packageName, sender) }

    private suspend fun await(prompt: Boolean = false, start: (android.content.IntentSender) -> Unit): PackageResult {
        val token = nextToken.incrementAndGet()
        val result = CompletableDeferred<PackageResult>()
        pending[token] = result
        try {
            val intent = Intent(app, PackageResultReceiver::class.java).setPackage(app.packageName).putExtra(EXTRA_TOKEN, token).putExtra(EXTRA_PROMPT, prompt)
            // The system adds the status extras, so the intent must be mutable on Android 12+.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
            start(PendingIntent.getBroadcast(app, token, intent, flags).intentSender)
            return withTimeoutOrNull(RESULT_TIMEOUT_MS) { result.await() } ?: PackageResult(false, "Android did not answer within ${RESULT_TIMEOUT_MS / 60_000} minutes")
        } finally {
            pending.remove(token)
        }
    }

    internal companion object {
        const val EXTRA_TOKEN = "com.hle.launcher.apps.TOKEN"
        const val EXTRA_PROMPT = "com.hle.launcher.apps.PROMPT"
        const val RESULT_TIMEOUT_MS = 5 * 60_000L
        private val nextToken = AtomicInteger()
        private val pending = ConcurrentHashMap<Int, CompletableDeferred<PackageResult>>()

        fun deliver(token: Int, result: PackageResult) {
            pending[token]?.complete(result)
        }
    }
}

/** Receives PackageInstaller results for [PackageGateway]. */
class PackageResultReceiver : BroadcastReceiver() {
    private companion object {
        const val PROMPT_BLOCKED =
            "The TV would not show Android's Install screen because another app was on screen. Send 'Go to home screen', or 'Allow self-updates' once, then try again"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val token = intent.getIntExtra(PackageGateway.EXTRA_TOKEN, -1)
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && intent.getBooleanExtra(PackageGateway.EXTRA_PROMPT, false)) {
            // Show Android's Install screen; the final result comes to this receiver again.
            @Suppress("DEPRECATION")
            val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
            // Android 10+ drops a screen opened from the background without any error, and the
            // update would then wait 5 minutes for nothing: say at once what the TV needs instead.
            val app = context.applicationContext as? HotelLauncherApp
            val mayOpen = app == null || app.container.activityTracker.front != null || HomeKeeper.canOpenFromBackground(context)
            if (!mayOpen) {
                PackageGateway.deliver(token, PackageResult(false, PROMPT_BLOCKED))
                return
            }
            val shown = confirm != null && runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess
            if (!shown) PackageGateway.deliver(token, PackageResult(false, "The TV did not show its Install screen"))
            return
        }
        val result = when (status) {
            PackageInstaller.STATUS_SUCCESS -> PackageResult(true, null)
            // Android wants the guest to confirm. Never shown on a hotel TV.
            PackageInstaller.STATUS_PENDING_USER_ACTION -> PackageResult(false, AppPlan.NEEDS_SETUP_MESSAGE)
            else -> PackageResult(false, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android refused the app (status $status)")
        }
        PackageGateway.deliver(token, result)
    }
}
