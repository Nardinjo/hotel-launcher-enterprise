package com.hle.launcher.commands

import android.annotation.SuppressLint
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import androidx.annotation.RequiresApi
import com.hle.launcher.apps.LocalAdb
import com.hle.launcher.assist.ActivityTracker
import com.hle.launcher.home.HomeKeeper
import com.hle.launcher.launcher.LauncherActivity
import com.hle.launcher.security.LauncherAdminReceiver
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Device operations on a real TV. Restart, screen off and clearing app data need the launcher to
 * be provisioned as device owner (`dpm set-device-owner`) or device admin; without that they fail
 * with an explanation instead of silently doing nothing.
 */
class AndroidDeviceControls(
    context: Context,
    private val tracker: ActivityTracker,
    private val localAdb: LocalAdb?,
) : DeviceControls {
    private val app = context.applicationContext
    private val audio = app.getSystemService(AudioManager::class.java)
    private val dpm = app.getSystemService(DevicePolicyManager::class.java)
    private val power = app.getSystemService(PowerManager::class.java)
    private val admin = ComponentName(app, LauncherAdminReceiver::class.java)

    override fun managementMode(): ManagementMode = when {
        dpm.isDeviceOwnerApp(app.packageName) -> ManagementMode.DEVICE_OWNER
        dpm.isAdminActive(admin) -> ManagementMode.DEVICE_ADMIN
        else -> ManagementMode.STANDARD
    }

    override fun isVolumeAdjustable(): Boolean = !audio.isVolumeFixed

    override fun setVolumePercent(percent: Int): Int {
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val index = Math.round(max * percent / 100f)
        audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, index, AudioManager.FLAG_SHOW_UI)
        return if (max > 0) Math.round(audio.getStreamVolume(AudioManager.STREAM_MUSIC) * 100f / max) else 0
    }

    override fun setMuted(muted: Boolean) {
        audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, if (muted) AudioManager.ADJUST_MUTE else AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI)
    }

    override fun isAppInstalled(packageName: String): Boolean =
        runCatching { app.packageManager.getApplicationInfo(packageName, 0) }.isSuccess

    private fun launchIntent(packageName: String): Intent? {
        val pm = app.packageManager
        return pm.getLeanbackLaunchIntentForPackage(packageName) ?: pm.getLaunchIntentForPackage(packageName)
    }

    override fun launchApp(packageName: String): Boolean {
        val intent = launchIntent(packageName) ?: return false
        app.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
        return true
    }

    override fun mayOpenScreens(): Boolean = tracker.front != null || HomeKeeper.canOpenFromBackground(app)

    override suspend fun launchAppThroughAdb(packageName: String): Boolean? {
        val component = launchIntent(packageName)?.component ?: return null
        val adb = localAdb ?: return false
        // NEW_TASK | RESET_TASK_IF_NEEDED, as launchApp() uses.
        return adb.shell("am start -n ${component.flattenToShortString()} -f 0x10200000")
    }

    override fun goHome() {
        app.startActivity(
            Intent(app, LauncherActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        )
    }

    override fun launcherInFront(): Boolean = tracker.front != null

    override suspend fun goHomeThroughAdb(): Boolean {
        val adb = localAdb ?: return false
        // NEW_TASK | CLEAR_TOP | SINGLE_TOP, as goHome() uses. adb's shell may always open screens.
        return adb.shell("am start -n ${app.packageName}/${LauncherActivity::class.java.name} -f 0x34000000")
    }

    override fun screenOff() = dpm.lockNow()

    @SuppressLint("WakelockTimeout")
    @Suppress("DEPRECATION")
    override fun screenOn() {
        // FULL_WAKE_LOCK with ACQUIRE_CAUSES_WAKEUP is still the supported way to wake a TV panel.
        val lock = power.newWakeLock(PowerManager.FULL_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "hle:remote-wake")
        lock.acquire(5_000)
    }

    override fun reboot() = dpm.reboot(admin)

    override fun clearAppData(packageName: String): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) clearAppDataP(packageName) else false

    @RequiresApi(Build.VERSION_CODES.P)
    private fun clearAppDataP(packageName: String): Boolean {
        val done = CountDownLatch(1)
        var cleared = false
        dpm.clearApplicationUserData(admin, packageName, app.mainExecutor) { _, succeeded ->
            cleared = succeeded
            done.countDown()
        }
        return done.await(30, TimeUnit.SECONDS) && cleared
    }

    override fun ownPackageName(): String = app.packageName
}
