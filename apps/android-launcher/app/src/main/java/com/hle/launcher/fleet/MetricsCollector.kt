package com.hle.launcher.fleet

import android.app.ActivityManager
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Environment
import android.os.StatFs
import android.os.SystemClock
import com.hle.launcher.BuildConfig
import java.io.File
import java.net.Inet4Address

/** Samples live health values for each heartbeat. Readings the platform does not allow are omitted. */
class MetricsCollector(context: Context) {
    private val app = context.applicationContext
    private val activityManager = app.getSystemService(ActivityManager::class.java)
    private val connectivity = app.getSystemService(ConnectivityManager::class.java)
    private val wifi = app.getSystemService(WifiManager::class.java)
    private var lastCpu: SystemReadings.CpuTimes? = null

    fun collect(): HeartbeatPayload {
        val memory = ActivityManager.MemoryInfo().also { activityManager.getMemoryInfo(it) }
        val stat = StatFs(Environment.getDataDirectory().path)
        val network = networkInfo()
        return HeartbeatPayload(
            launcherVersion = BuildConfig.VERSION_NAME,
            launcherVersionCode = BuildConfig.VERSION_CODE,
            ipAddress = network.ipAddress,
            metrics = HeartbeatMetrics(
                cpuPercent = cpuPercent()?.let { Math.round(it * 10) / 10.0 },
                memoryUsedMb = (memory.totalMem - memory.availMem) / MB,
                memoryTotalMb = memory.totalMem / MB,
                storageUsedMb = (stat.totalBytes - stat.availableBytes) / MB,
                storageTotalMb = stat.totalBytes / MB,
                temperatureC = temperature()?.let { Math.round(it * 10) / 10.0 },
                uptimeSeconds = SystemClock.elapsedRealtime() / 1000,
                wifiRssi = network.wifiRssi,
                networkType = network.type,
            ),
        )
    }

    /** The TV's IPv4 address on the local network, shown to staff when it asks to be added. */
    fun localIpAddress(): String? = runCatching { networkInfo().ipAddress }.getOrNull()

    /** /proc/stat is readable on most TV builds; newer Android versions may deny it. */
    private fun cpuPercent(): Double? {
        val line = runCatching { File("/proc/stat").bufferedReader().use { it.readLine() } }.getOrNull() ?: return null
        val current = SystemReadings.parseCpuLine(line) ?: return null
        val previous = lastCpu
        lastCpu = current
        return previous?.let { SystemReadings.cpuPercent(it, current) }
    }

    private fun temperature(): Double? {
        val zones = File("/sys/class/thermal").listFiles { f -> f.name.startsWith("thermal_zone") } ?: return null
        return SystemReadings.pickTemperature(
            zones.mapNotNull { zone ->
                runCatching { File(zone, "type").readText() to File(zone, "temp").readText() }.getOrNull()
            },
        )
    }

    private data class NetworkInfo(val type: String?, val ipAddress: String?, val wifiRssi: Int?)

    @Suppress("DEPRECATION") // WifiManager.connectionInfo is the only RSSI source below Android 12.
    private fun networkInfo(): NetworkInfo {
        val active = connectivity.activeNetwork ?: return NetworkInfo(null, null, null)
        val caps = connectivity.getNetworkCapabilities(active)
        val type = when {
            caps == null -> null
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            else -> "other"
        }
        val ip = connectivity.getLinkProperties(active)?.linkAddresses
            ?.map { it.address }
            ?.firstOrNull { it is Inet4Address && !it.isLoopbackAddress }
            ?.hostAddress
        val rssi = if (type == "wifi") runCatching { wifi?.connectionInfo?.rssi }.getOrNull()?.takeIf { it in -150..-1 } else null
        return NetworkInfo(type, ip, rssi)
    }

    private companion object {
        const val MB = 1024L * 1024L
    }
}
