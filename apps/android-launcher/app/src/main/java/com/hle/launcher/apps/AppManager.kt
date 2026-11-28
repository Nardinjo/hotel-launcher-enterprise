package com.hle.launcher.apps

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.util.Log
import androidx.core.content.ContextCompat
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.AppReport
import com.hle.launcher.network.DeviceConfig
import java.io.File
import java.io.IOException
import java.security.DigestInputStream
import java.security.MessageDigest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.Request

/**
 * Keeps the TV's apps in line with its hotel: downloads and installs the version the hotel rolls
 * out (device owner only), and reports what is installed so staff can see each TV's state.
 */
class AppManager(
    context: Context,
    private val scope: CoroutineScope,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    private val config: Flow<DeviceConfig?>,
    private val deviceOwner: () -> Boolean,
) {
    private val app = context.applicationContext
    private val packages = PackageGateway(app)
    private val downloads = File(app.filesDir, "apps")
    private val mutex = Mutex()
    private var apps: List<DeviceConfig.App> = emptyList()
    private val inProgress = mutableMapOf<String, AppState>()
    private val failures = mutableMapOf<String, InstallFailure>()
    private var lastReport: AppReport? = null
    private val installedState = MutableStateFlow<Map<String, InstalledApp>>(emptyMap())

    /** Installed versions of the hotel's apps; changes when apps are installed or removed. */
    val installed: StateFlow<Map<String, InstalledApp>> = installedState.asStateFlow()

    fun start() {
        scope.launch {
            config.map { it?.apps ?: emptyList() }.distinctUntilChanged().collect {
                mutex.withLock { apps = it }
                sync()
            }
        }
        // Apps installed or removed by hand (or by us) change the home screen and the report.
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_REPLACED)
            addDataScheme("package")
        }
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                scope.launch { sync() }
            }
        }
        // Package broadcasts are protected: only the system can send them.
        ContextCompat.registerReceiver(app, receiver, filter, ContextCompat.RECEIVER_EXPORTED)
        // Retries failed installs once their back-off has passed.
        scope.launch {
            while (true) {
                delay(RETRY_CHECK_MS)
                sync()
            }
        }
    }

    /** Installs what is due and reports; safe to call often. */
    suspend fun sync(): Unit = mutex.withLock {
        refreshInstalled()
        val owner = runCatching(deviceOwner).getOrDefault(false)
        report(owner)
        for (target in AppPlan.toInstall(apps, installedState.value, owner, failures, System.currentTimeMillis())) {
            val error = try {
                installOne(target, owner)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Installing ${target.packageName} failed", e)
                e.message ?: e.javaClass.simpleName
            }
            inProgress.remove(target.packageName)
            if (error == null) {
                failures.remove(target.packageName)
            } else {
                val previous = failures[target.packageName]?.takeIf { it.releaseId == target.release?.id }
                failures[target.packageName] = InstallFailure(target.release!!.id, error, (previous?.attempts ?: 0) + 1, System.currentTimeMillis())
            }
            refreshInstalled()
            report(owner)
        }
        cleanDownloads()
    }

    /** Returns null on success, else why it failed. */
    private suspend fun installOne(target: DeviceConfig.App, owner: Boolean): String? {
        val release = target.release ?: return null
        inProgress[target.packageName] = AppState.DOWNLOADING
        report(owner)
        val apk = download(release) ?: return "Could not download version ${release.versionName.ifEmpty { release.versionCode.toString() }}"
        inProgress[target.packageName] = AppState.INSTALLING
        report(owner)
        try {
            if (AppPlan.actionFor(target, installedState.value[target.packageName]) == InstallAction.DOWNGRADE) {
                val removed = packages.uninstall(target.packageName)
                if (!removed.ok) return "Could not remove the newer version to roll back: ${removed.message}"
            }
            val result = packages.install(apk, target.packageName)
            return if (result.ok) null else result.message ?: "Android refused the app"
        } finally {
            withContext(Dispatchers.IO) { apk.delete() }
        }
    }

    /** Downloads with the device's credentials and checks size and SHA-256 against the release. */
    private suspend fun download(release: DeviceConfig.Release): File? = withContext(Dispatchers.IO) {
        val c = credentials.current() ?: return@withContext null
        downloads.mkdirs()
        if (downloads.usableSpace < release.sizeBytes * 2) throw IOException("Not enough storage for ${release.sizeBytes / 1_048_576} MB")
        val file = File(downloads, "${release.id}.apk")
        val part = File(downloads, "${release.id}.apk.part")
        val request = Request.Builder()
            .url(c.serverUrl.trimEnd('/') + release.downloadPath)
            .header("Authorization", "Device ${c.deviceId}:${c.secret}")
            .build()
        factory.http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                Log.w(TAG, "APK download failed with HTTP ${response.code}")
                return@withContext null
            }
            val body = response.body ?: return@withContext null
            val digest = MessageDigest.getInstance("SHA-256")
            DigestInputStream(body.byteStream(), digest).use { input -> part.outputStream().use { input.copyTo(it) } }
            val sha = AppPlan.sha256Hex(digest.digest())
            if (part.length() != release.sizeBytes || !sha.equals(release.sha256, ignoreCase = true)) {
                part.delete()
                throw IOException("The downloaded file does not match the release checksum")
            }
        }
        if (!part.renameTo(file)) throw IOException("Could not store the downloaded app")
        file
    }

    private suspend fun refreshInstalled() {
        installedState.value = withContext(Dispatchers.IO) { packages.installed(apps.map { it.packageName }) }
    }

    private suspend fun report(owner: Boolean) {
        val body = AppPlan.report(apps, installedState.value, owner, inProgress, failures)
        if (body == lastReport) return
        val c = credentials.current() ?: return
        try {
            val response = factory.platformApi(c.serverUrl).reportApps("Device ${c.deviceId}:${c.secret}", body)
            if (response.isSuccessful) lastReport = body else Log.w(TAG, "App report failed with HTTP ${response.code()}")
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            Log.w(TAG, "App report failed: ${e.message}")
        }
    }

    private suspend fun cleanDownloads(): Unit = withContext(Dispatchers.IO) {
        downloads.listFiles()?.forEach { it.delete() }
    }

    private companion object {
        const val TAG = "Apps"
        const val RETRY_CHECK_MS = 5 * 60_000L
    }
}
