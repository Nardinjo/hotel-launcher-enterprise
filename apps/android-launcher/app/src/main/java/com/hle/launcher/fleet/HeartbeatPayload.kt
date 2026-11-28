package com.hle.launcher.fleet

import kotlinx.serialization.Serializable

/** Wire format of the `heartbeat` event on the server's /device namespace. */
@Serializable
data class HeartbeatPayload(
    val launcherVersion: String,
    /** The versionCode, which OTA compares to decide whether this TV needs an update. */
    val launcherVersionCode: Int? = null,
    val ipAddress: String? = null,
    /** device_owner, device_admin or standard: tells the server which commands can work. */
    val managementMode: String? = null,
    val metrics: HeartbeatMetrics,
)

@Serializable
data class HeartbeatMetrics(
    val cpuPercent: Double? = null,
    val memoryUsedMb: Long? = null,
    val memoryTotalMb: Long? = null,
    val storageUsedMb: Long? = null,
    val storageTotalMb: Long? = null,
    val temperatureC: Double? = null,
    val uptimeSeconds: Long? = null,
    val wifiRssi: Int? = null,
    val networkType: String? = null,
)
