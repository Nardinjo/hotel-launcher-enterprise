package com.hle.launcher.apps

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.hle.launcher.commands.SelfUpdateAccess
import dadb.AdbAuthException
import dadb.AdbKeyPair
import dadb.Dadb
import dadb.InstallResult
import dadb.UninstallResult
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Hotel Launcher's own adb connection to the TV it runs on (127.0.0.1:5555). TVs set up with the
 * TV installer have Network debugging on; once someone at the TV allows the launcher's key
 * ("Allow USB debugging?", Always allow), the launcher installs updates and apps through adb, which
 * Android does silently, without device owner and without a factory reset.
 *
 * The launcher only connects after the TV installer asked it to ([requestPermission]) and the key
 * was allowed, so guests never see the question.
 */
class LocalAdb(context: Context, private val scope: CoroutineScope) : SelfUpdateAccess {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val keyDir = File(app.noBackupFilesDir, "adb")
    private val lock = Mutex()

    @Volatile
    private var asking = false

    /** What the TV installer reads back; the numbers are the broadcast's result code. */
    enum class Status(val code: Int) { ALLOWED(10), WAITING(11), NOT_ALLOWED(12), UNSUPPORTED(13) }

    /** The adb client needs Android 8 (java.util.Base64 and friends). */
    val supported: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O

    /** The TV allowed the launcher's key, as far as the launcher last saw. */
    val allowed: Boolean get() = supported && prefs.getBoolean(KEY_ALLOWED, false)

    override fun status(): Status = when {
        !supported -> Status.UNSUPPORTED
        asking -> Status.WAITING
        allowed -> Status.ALLOWED
        else -> Status.NOT_ALLOWED
    }

    /**
     * Connects with a long timeout, so the TV shows "Allow USB debugging?" for the launcher's key
     * while someone stands at it. Returns at once; [status] tells how it went.
     */
    override fun requestPermission() {
        if (!supported || asking) return
        asking = true
        scope.launch {
            try {
                lock.withLock {
                    val ok = probe(ALLOW_TIMEOUT_MS)
                    setAllowed(ok)
                    if (ok) grantMissing()
                }
            } finally {
                asking = false
            }
        }
    }

    /**
     * Android forgets adb keys that have not connected for 7 days (Android 11+, unless the TV
     * installer turned that off), so connect about once a day to stay allowed.
     */
    fun start() {
        if (!supported) return
        scope.launch {
            var granted = false
            var grantTries = 0
            while (true) {
                val stale = System.currentTimeMillis() - prefs.getLong(KEY_LAST_OK, 0) > KEEP_ALIVE_MS
                val tryGrants = !granted && grantTries < GRANT_TRIES && grantsMissing()
                if (allowed && (stale || tryGrants)) {
                    if (tryGrants) grantTries++
                    lock.withLock { if (allowed && probe(PROBE_TIMEOUT_MS)) granted = grantMissing() }
                }
                delay(if (allowed && !granted && grantTries < GRANT_TRIES) GRANT_RETRY_MS else CHECK_INTERVAL_MS)
            }
        }
    }

    suspend fun install(apk: File): PackageResult = withAdb { dadb ->
        when (val result = dadb.install(apk, "-r")) {
            InstallResult.Success -> PackageResult(true, null)
            is InstallResult.Failure -> PackageResult(false, result.reason.trim().ifEmpty { "Android refused the app" })
        }
    }

    suspend fun uninstall(packageName: String): PackageResult = withAdb { dadb ->
        when (val result = dadb.uninstall(packageName)) {
            UninstallResult.Success -> PackageResult(true, null)
            is UninstallResult.Failure -> PackageResult(false, result.reason.trim().ifEmpty { "Android did not remove the app" })
        }
    }

    /**
     * A PNG of the whole screen, whatever app is showing, through adb on the TV. Null when adb is
     * not allowed, busy with an install, or fails; it never waits for someone to press OK.
     */
    suspend fun screencap(): ByteArray? {
        if (!allowed || !lock.tryLock()) return null
        try {
            return withContext(Dispatchers.IO) {
                try {
                    open(SCREENCAP_TIMEOUT_MS).use { adb ->
                        adb.open("exec:screencap -p").use { it.source.readByteArray() }
                    }.takeIf { it.size > PNG_HEADER_BYTES }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: AdbAuthException) {
                    Log.w(TAG, "The TV no longer allows the launcher's adb key")
                    setAllowed(false)
                    null
                } catch (e: Exception) {
                    Log.w(TAG, "screencap through adb failed: ${e.message}")
                    null
                }
            }
        } finally {
            lock.unlock()
        }
    }

    /**
     * Runs a short shell command through adb on the TV, e.g. `am start`, which Android never blocks.
     * False when adb is not allowed, busy with an install, or the command fails; it never waits for
     * someone to press OK.
     */
    suspend fun shell(command: String): Boolean {
        if (!allowed || !lock.tryLock()) return false
        try {
            return exec(command)
        } finally {
            lock.unlock()
        }
    }

    private suspend fun exec(command: String): Boolean = withContext(Dispatchers.IO) {
        try {
            open(KEY_TIMEOUT_MS).use { it.shell(command).exitCode == 0 }
        } catch (e: CancellationException) {
            throw e
        } catch (e: AdbAuthException) {
            Log.w(TAG, "The TV no longer allows the launcher's adb key")
            setAllowed(false)
            false
        } catch (e: Exception) {
            Log.w(TAG, "adb shell '$command' failed: ${e.message}")
            false
        }
    }

    /**
     * Whether the launcher still lacks what it needs to bring its screens up from the background
     * ("display over other apps") or to show Android's Install screen ("install unknown apps").
     * TVs set up by hand, rather than with the TV installer, usually lack both, which is why some
     * TVs ignored "Go to home screen" or "Open app".
     */
    private fun grantsMissing(): Boolean =
        !Settings.canDrawOverlays(app) || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !app.packageManager.canRequestPackageInstalls())

    /** Grants those through adb, as the TV installer does. Call with [lock] held. True when nothing is missing any more. */
    private suspend fun grantMissing(): Boolean {
        if (!grantsMissing()) return true
        val pkg = app.packageName
        exec("appops set $pkg SYSTEM_ALERT_WINDOW allow")
        exec("appops set $pkg REQUEST_INSTALL_PACKAGES allow")
        val done = !grantsMissing()
        Log.i(TAG, if (done) "Allowed the launcher to open its screens and Android's Install screen" else "Some TVs refuse appops: permissions still missing")
        return done
    }

    /** Kept open during remote assistance, so key presses do not each connect again. */
    private var keyConnection: Dadb? = null

    /**
     * Presses a remote key through adb (`input keyevent`), which works in every app like the real
     * remote. False when adb is not allowed, busy with an install, or fails.
     */
    suspend fun pressKey(keyCode: Int): Boolean {
        if (!allowed || !lock.tryLock()) return false
        try {
            return withContext(Dispatchers.IO) {
                for (attempt in 1..2) {
                    try {
                        val adb = keyConnection ?: open(KEY_TIMEOUT_MS).also { keyConnection = it }
                        return@withContext adb.shell("input keyevent $keyCode").exitCode == 0
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: AdbAuthException) {
                        closeKeyConnection()
                        setAllowed(false)
                        return@withContext false
                    } catch (e: Exception) {
                        // A connection left idle may have been closed by the TV: connect again once.
                        closeKeyConnection()
                        if (attempt == 2) Log.w(TAG, "Key press through adb failed: ${e.message}")
                    }
                }
                false
            }
        } finally {
            lock.unlock()
        }
    }

    /** Closes the connection kept for key presses, when remote assistance ends. */
    fun closeKeyConnection() {
        val adb = keyConnection ?: return
        keyConnection = null
        runCatching { adb.close() }
    }

    /** Checks the key is still allowed (quickly, so no question waits on screen), then runs [block]. */
    private suspend fun withAdb(block: (Dadb) -> PackageResult): PackageResult {
        if (!supported) return PackageResult(false, AppPlan.NEEDS_SETUP_MESSAGE)
        return lock.withLock {
            if (!probe(PROBE_TIMEOUT_MS)) {
                return@withLock PackageResult(false, if (allowed) NETWORK_DEBUGGING_OFF else AppPlan.NEEDS_SETUP_MESSAGE)
            }
            withContext(Dispatchers.IO) {
                try {
                    open(INSTALL_TIMEOUT_MS).use(block)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: IOException) {
                    Log.w(TAG, "adb on the TV failed", e)
                    PackageResult(false, "adb on the TV failed: ${e.message ?: e.javaClass.simpleName}")
                }
            }
        }
    }

    /**
     * Whether adb on the TV accepts the launcher's key. A refused key clears [allowed]; a closed
     * port (Network debugging off, or not up yet after a restart) leaves it as it was.
     */
    private suspend fun probe(timeoutMs: Int): Boolean = withContext(Dispatchers.IO) {
        try {
            open(timeoutMs).use { it.shell("echo ok") }
            prefs.edit().putLong(KEY_LAST_OK, System.currentTimeMillis()).apply()
            setAllowed(true)
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: AdbAuthException) {
            Log.w(TAG, "The TV did not allow the launcher's adb key")
            setAllowed(false)
            false
        } catch (e: Exception) {
            Log.w(TAG, "No adb on the TV: ${e.message}")
            false
        }
    }

    private fun open(socketTimeoutMs: Int): Dadb = connectTo(HOST, socketTimeoutMs)

    /**
     * An adb connection with the launcher's key to [host], this TV or another on its network. The
     * handshake happens on first use; a TV that does not know the key asks "Allow USB debugging?"
     * and the first call waits up to [socketTimeoutMs] for someone to press OK.
     */
    fun connectTo(host: String, socketTimeoutMs: Int): Dadb {
        if (!supported) throw IOException("adb from the TV itself needs Android 8 or newer")
        return Dadb.create(host, PORT, keyPair(), CONNECT_TIMEOUT_MS, socketTimeoutMs)
    }

    @Synchronized
    private fun keyPair(): AdbKeyPair {
        val private = File(keyDir, "adbkey")
        val public = File(keyDir, "adbkey.pub")
        if (!private.exists() || !public.exists()) {
            AdbKeyPair.generate(private, public)
            // The name adb shows for the key; the TV shows its fingerprint.
            public.writeText(public.readText().replace("unknown@unknown", "HotelLauncher@tv"))
        }
        return AdbKeyPair.read(private, public)
    }

    private fun setAllowed(value: Boolean) {
        prefs.edit().putBoolean(KEY_ALLOWED, value).apply()
    }

    private companion object {
        const val TAG = "LocalAdb"
        const val PREFS = "local_adb"
        const val KEY_ALLOWED = "allowed"
        const val KEY_LAST_OK = "last_ok"
        const val HOST = "127.0.0.1"
        const val PORT = 5555
        const val CONNECT_TIMEOUT_MS = 5_000
        const val PROBE_TIMEOUT_MS = 15_000
        /** Long enough to walk to the TV and press OK. */
        const val ALLOW_TIMEOUT_MS = 120_000
        /** Streaming and optimising a large APK. */
        const val INSTALL_TIMEOUT_MS = 10 * 60_000
        const val SCREENCAP_TIMEOUT_MS = 10_000
        const val KEY_TIMEOUT_MS = 5_000
        const val PNG_HEADER_BYTES = 8
        const val KEEP_ALIVE_MS = 20 * 60 * 60_000L
        const val CHECK_INTERVAL_MS = 60 * 60_000L
        /** Network debugging may come up some minutes after boot: try the missing permissions again soon. */
        const val GRANT_RETRY_MS = 5 * 60_000L
        const val GRANT_TRIES = 6
        const val NETWORK_DEBUGGING_OFF = "adb on the TV did not answer: check that Network debugging is still on in the TV's Developer options"
    }
}
