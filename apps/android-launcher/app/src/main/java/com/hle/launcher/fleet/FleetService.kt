package com.hle.launcher.fleet

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.hle.launcher.R
import com.hle.launcher.container

/**
 * Keeps the management connection alive while guests use other apps. Runs in the foreground so the
 * system does not kill the heartbeat; on a TV the notification is not shown to guests.
 */
class FleetService : Service() {
    override fun onCreate() {
        super.onCreate()
        startInForeground()
        application.container.fleetConnection.start()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startInForeground() {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, getString(R.string.fleet_channel_name), NotificationManager.IMPORTANCE_MIN),
            )
        }
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(getString(R.string.fleet_notification_title))
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
    }

    companion object {
        private const val TAG = "FleetService"
        private const val CHANNEL_ID = "fleet"
        private const val NOTIFICATION_ID = 1

        /** Safe to call repeatedly. Only allowed from the foreground or right after boot. */
        fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, FleetService::class.java))
            } catch (e: IllegalStateException) {
                // Android 12+ from the background; the connection still runs while the process lives.
                Log.w(TAG, "Cannot start the fleet service from the background", e)
            } catch (e: SecurityException) {
                Log.w(TAG, "The TV does not allow the fleet service", e)
            }
        }
    }
}
