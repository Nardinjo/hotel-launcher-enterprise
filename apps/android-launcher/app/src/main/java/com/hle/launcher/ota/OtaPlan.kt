package com.hle.launcher.ota

import com.hle.launcher.network.DeviceConfig

/** What the launcher does about an offered update right now. */
sealed interface OtaStep {
    /** Nothing offered, or this launcher is already that version or newer. */
    data object None : OtaStep

    /** Updated: tell the server (once) so the campaign can count it. */
    data object ReportUpdated : OtaStep

    /** Nothing lets this TV update silently yet (see [com.hle.launcher.apps.InstallRoute]). */
    data object NeedsSetup : OtaStep

    /** Outside the window, a guest is using the TV, or a failure is backing off. */
    data class Wait(val reason: String) : OtaStep

    data object Install : OtaStep
}

object OtaPlan {
    /** "HH:MM" to minutes after midnight; null when malformed. */
    fun minutes(time: String): Int? {
        val parts = time.split(':').mapNotNull { it.toIntOrNull() }
        if (parts.size != 2 || parts[0] !in 0..23 || parts[1] !in 0..59) return null
        return parts[0] * 60 + parts[1]
    }

    /** Whether `now` (minutes after midnight) is in the window; it may end after midnight, and equal ends mean always. */
    fun inWindow(now: Int, start: String, end: String): Boolean {
        val s = minutes(start) ?: return false
        val e = minutes(end) ?: return false
        return when {
            s == e -> true
            s < e -> now in s until e
            else -> now >= s || now < e
        }
    }

    fun next(
        ota: DeviceConfig.Ota?,
        ownVersionCode: Int,
        canInstall: Boolean,
        nowMinutes: Int,
        homeVisible: Boolean,
        retryAtMillis: Long?,
        nowMillis: Long,
    ): OtaStep = when {
        ota == null -> OtaStep.None
        ownVersionCode >= ota.build.versionCode -> OtaStep.ReportUpdated
        !canInstall -> OtaStep.NeedsSetup
        !inWindow(nowMinutes, ota.windowStart, ota.windowEnd) -> OtaStep.Wait("outside the update window")
        !homeVisible -> OtaStep.Wait("the TV is in use")
        retryAtMillis != null && nowMillis < retryAtMillis -> OtaStep.Wait("retrying after a failure")
        else -> OtaStep.Install
    }
}
