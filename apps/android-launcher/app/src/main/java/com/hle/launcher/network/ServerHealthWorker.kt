package com.hle.launcher.network

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.hle.launcher.HotelLauncherApp
import java.util.concurrent.TimeUnit

/**
 * Background reachability check so the launcher logs connectivity problems even while a guest
 * is watching another app. Enrolled TVs report through the realtime heartbeat in FleetService;
 * this worker covers TVs that are not enrolled yet.
 */
class ServerHealthWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val container = (applicationContext as HotelLauncherApp).container
        val url = container.serverConfig.current() ?: return Result.success()
        return when (val status = container.serverProbe.check(url)) {
            is ServerStatus.Online -> Result.success()
            is ServerStatus.Offline -> {
                Log.w(TAG, "Management server unreachable: ${status.reason}")
                Result.retry()
            }
            else -> Result.success()
        }
    }

    companion object {
        private const val TAG = "ServerHealthWorker"
        private const val UNIQUE_NAME = "server-health"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<ServerHealthWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(UNIQUE_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
