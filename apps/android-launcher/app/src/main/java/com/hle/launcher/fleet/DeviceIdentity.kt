package com.hle.launcher.fleet

import android.annotation.SuppressLint
import android.content.Context
import android.provider.Settings
import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import com.hle.launcher.device.DeviceInfo
import com.hle.launcher.network.RegistrationRequest
import java.util.UUID

/**
 * Stable identifier the server uses to recognise this TV when it enrolls again (for example after
 * the launcher is reinstalled), so it keeps its history instead of appearing as a new TV.
 */
class DeviceIdentity(private val context: Context, private val dao: ConfigDao) {
    // ANDROID_ID is per device and signing key, survives reinstalls and is reset by a factory reset,
    // which is the lifetime we want for a fleet identity.
    @SuppressLint("HardwareIds")
    suspend fun hardwareId(): String {
        val androidId = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        if (!androidId.isNullOrBlank() && androidId != BROKEN_EMULATOR_ID) return "android-$androidId"
        dao.get(KEY_FALLBACK_ID)?.let { return it }
        val generated = "generated-${UUID.randomUUID()}"
        dao.put(ConfigEntry(KEY_FALLBACK_ID, generated, System.currentTimeMillis()))
        return generated
    }

    suspend fun registration(enrollmentCode: String): RegistrationRequest {
        val info = DeviceInfo.current()
        return RegistrationRequest(
            enrollmentCode = enrollmentCode,
            hardwareId = hardwareId(),
            manufacturer = info.manufacturer,
            model = info.model,
            androidVersion = info.androidVersion,
            sdkInt = info.sdkInt,
            launcherVersion = info.launcherVersion,
            launcherVersionCode = info.launcherVersionCode,
        )
    }

    private companion object {
        const val KEY_FALLBACK_ID = "device.fallback_id"
        const val BROKEN_EMULATOR_ID = "9774d56d682e549c"
    }
}
