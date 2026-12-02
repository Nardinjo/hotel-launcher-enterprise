package com.hle.launcher.home

import android.app.Application
import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import androidx.core.content.ContextCompat
import com.hle.launcher.alarm.AlarmRingActivity
import com.hle.launcher.assist.ActivityTracker
import com.hle.launcher.launcher.LauncherActivity
import com.hle.launcher.security.LauncherAdminReceiver

/**
 * Keeps Hotel Launcher as the TV's home screen: the screen that comes up after a restart and when
 * the TV is switched on, so guests always start at the hotel's welcome screen.
 *
 * - As device owner it makes itself Android's home app for good.
 * - At boot, and when the TV is switched on while another app is in front, it opens the home screen.
 *   Android only allows that to the device owner or to an app allowed to "display over other apps"
 *   (`adb shell appops set com.hle.launcher SYSTEM_ALERT_WINDOW allow`), see docs/tv-provisioning.md.
 */
object HomeKeeper {
    private const val TAG = "HomeKeeper"
    private const val SETTLE_MS = 1_500L

    private fun isDeviceOwner(context: Context): Boolean =
        context.getSystemService(DevicePolicyManager::class.java)?.isDeviceOwnerApp(context.packageName) == true

    /** As device owner, makes this launcher the home app, so the TV's own launcher never comes back. */
    fun claimHome(context: Context) {
        if (!isDeviceOwner(context)) return
        val dpm = context.getSystemService(DevicePolicyManager::class.java) ?: return
        val filter = IntentFilter(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_HOME)
            addCategory(Intent.CATEGORY_DEFAULT)
        }
        try {
            dpm.addPersistentPreferredActivity(ComponentName(context, LauncherAdminReceiver::class.java), filter, ComponentName(context, LauncherActivity::class.java))
        } catch (e: SecurityException) {
            Log.w(TAG, "Could not make Hotel Launcher the home app", e)
        }
    }

    /** Whether Hotel Launcher is the TV's home app now (chosen by someone, the TV installer or as device owner). */
    fun isHomeApp(context: Context): Boolean {
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val resolved = runCatching { context.packageManager.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY) }.getOrNull()
        return resolved?.activityInfo?.packageName == context.packageName
    }

    /**
     * Whether Android lets this app bring a screen up on its own, from the background: Android
     * always allows the TV's home app and the device owner, and apps allowed to display over others.
     */
    fun canOpenFromBackground(context: Context): Boolean = isDeviceOwner(context) || Settings.canDrawOverlays(context) || isHomeApp(context)

    /** Opens the home screen (which shows the welcome screen after power-on) where Android allows it. */
    fun openHome(context: Context) {
        if (!canOpenFromBackground(context)) return
        try {
            context.startActivity(
                Intent(context, LauncherActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            )
        } catch (e: RuntimeException) {
            Log.w(TAG, "Could not open the home screen", e)
        }
    }

    /**
     * When the TV is switched on with another app in front (a streaming app the guest left open),
     * comes back to the home screen. Our own screens, such as a ringing alarm, stay.
     */
    fun watchPowerOn(app: Application, tracker: ActivityTracker) {
        val main = Handler(Looper.getMainLooper())
        // SCREEN_ON is only sent to receivers registered at run time; it is a protected broadcast.
        ContextCompat.registerReceiver(
            app,
            object : BroadcastReceiver() {
                override fun onReceive(context: Context, intent: Intent) {
                    if (intent.action != Intent.ACTION_SCREEN_ON) return
                    main.postDelayed({
                        if (tracker.front == null && !AlarmRingActivity.showing) openHome(app)
                    }, SETTLE_MS)
                }
            },
            IntentFilter(Intent.ACTION_SCREEN_ON),
            ContextCompat.RECEIVER_EXPORTED,
        )
    }
}
