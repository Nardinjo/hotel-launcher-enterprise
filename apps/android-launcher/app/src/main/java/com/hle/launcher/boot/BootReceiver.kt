package com.hle.launcher.boot

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.hle.launcher.fleet.FleetService
import com.hle.launcher.home.HomeKeeper
import com.hle.launcher.network.ServerHealthWorker

/** Re-arms background work and the management connection after a reboot or a launcher update, and opens the home screen at boot. */
class BootReceiver : BroadcastReceiver() {
    private companion object {
        /** What TVs with "fast boot" (TCL, Hisense, HTC-based builds) send instead of BOOT_COMPLETED. */
        val QUICK_BOOT: Set<String?> = setOf("android.intent.action.QUICKBOOT_POWERON", "com.htc.intent.action.QUICKBOOT_POWERON")
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_LOCKED_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            in QUICK_BOOT -> {
                ServerHealthWorker.schedule(context.applicationContext)
                FleetService.start(context.applicationContext)
                // TVs whose own launcher still comes up at boot: open the hotel's home screen instead.
                // After a launcher update the TV was on the home screen (or staff asked for it), so
                // come back to it rather than leave the TV's own launcher showing.
                if (intent.action != Intent.ACTION_LOCKED_BOOT_COMPLETED) HomeKeeper.openHome(context.applicationContext)
            }
        }
    }
}
