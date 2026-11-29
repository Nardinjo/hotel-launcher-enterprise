package com.hle.launcher.device

import android.os.Build
import com.hle.launcher.BuildConfig

/** Static hardware and software facts about this TV. */
data class DeviceInfo(
    val manufacturer: String,
    val model: String,
    val androidVersion: String,
    val sdkInt: Int,
    val launcherVersion: String,
    val launcherVersionCode: Int = BuildConfig.VERSION_CODE,
) {
    companion object {
        fun current() = DeviceInfo(
            manufacturer = Build.MANUFACTURER,
            model = Build.MODEL,
            androidVersion = Build.VERSION.RELEASE,
            sdkInt = Build.VERSION.SDK_INT,
            launcherVersion = BuildConfig.VERSION_NAME,
        )
    }
}
