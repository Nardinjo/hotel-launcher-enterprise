package com.hle.launcher.apps

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.hle.launcher.HotelLauncherApp

/**
 * The TV installer's way in, over adb from the laptop:
 *
 *     am broadcast -a com.hle.launcher.action.ALLOW_LOCAL_ADB -n com.hle.launcher/.apps.AdbSetupReceiver
 *     am broadcast -a com.hle.launcher.action.LOCAL_ADB_STATUS -n com.hle.launcher/.apps.AdbSetupReceiver
 *
 * The first makes the TV ask "Allow USB debugging?" for the launcher's own key; both answer with
 * [LocalAdb.Status] as the result code. Only adb's shell may send them (the manifest requires the
 * DUMP permission, which apps cannot get).
 */
class AdbSetupReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val localAdb = (context.applicationContext as HotelLauncherApp).container.localAdb
        if (intent.action == ACTION_ALLOW) localAdb.requestPermission()
        resultCode = localAdb.status().code
    }

    companion object {
        const val ACTION_ALLOW = "com.hle.launcher.action.ALLOW_LOCAL_ADB"
        const val ACTION_STATUS = "com.hle.launcher.action.LOCAL_ADB_STATUS"
    }
}
