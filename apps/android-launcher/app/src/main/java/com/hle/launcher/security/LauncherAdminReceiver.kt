package com.hle.launcher.security

import android.app.admin.DeviceAdminReceiver

/**
 * Device admin component. Hotels provision the launcher as device owner once per TV
 * (`adb shell dpm set-device-owner com.hle.launcher/.security.LauncherAdminReceiver`), which lets
 * remote commands restart the TV, turn the screen off and clear guest app data.
 */
class LauncherAdminReceiver : DeviceAdminReceiver()
