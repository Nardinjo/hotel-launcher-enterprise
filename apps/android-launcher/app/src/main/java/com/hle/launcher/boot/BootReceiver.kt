package com.hle.launcher.boot

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.hle.launcher.fleet.FleetService
import com.hle.launcher.network.ServerHealthWorker

/** Re-arms background work and the management connection after a reboot or a launcher update. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_LOCKED_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                ServerHealthWorker.schedule(context.applicationContext)
                FleetService.start(context.applicationContext)
            }
        }
    }
}
