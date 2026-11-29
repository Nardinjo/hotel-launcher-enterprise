package com.hle.launcher.apps

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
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
 * Installs and removes apps through PackageInstaller. Android commits without asking only when
 * the launcher is device owner; otherwise it wants the user to confirm, which a guest TV cannot
 * do, so such sessions are abandoned and reported.
 */
class PackageGateway(context: Context) {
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

    suspend fun install(apk: File, packageName: String): PackageResult {
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(packageName)
            setSize(apk.length())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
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
        return await { sender -> installer.openSession(sessionId).use { it.commit(sender) } }
            .also { if (!it.ok) runCatching { installer.abandonSession(sessionId) } }
    }

    /** Removes an app; needed before installing an older version. App data is lost. */
    suspend fun uninstall(packageName: String): PackageResult = await { sender -> installer.uninstall(packageName, sender) }

    private suspend fun await(start: (android.content.IntentSender) -> Unit): PackageResult {
        val token = nextToken.incrementAndGet()
        val result = CompletableDeferred<PackageResult>()
        pending[token] = result
        try {
            val intent = Intent(app, PackageResultReceiver::class.java).setPackage(app.packageName).putExtra(EXTRA_TOKEN, token)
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
    override fun onReceive(context: Context, intent: Intent) {
        val token = intent.getIntExtra(PackageGateway.EXTRA_TOKEN, -1)
        val result = when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_SUCCESS -> PackageResult(true, null)
            // Not device owner: Android wants the guest to confirm. Never shown on a hotel TV.
            PackageInstaller.STATUS_PENDING_USER_ACTION -> PackageResult(false, AppPlan.NEEDS_OWNER_MESSAGE)
            else -> PackageResult(false, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android refused the app (status $status)")
        }
        PackageGateway.deliver(token, result)
    }
}
