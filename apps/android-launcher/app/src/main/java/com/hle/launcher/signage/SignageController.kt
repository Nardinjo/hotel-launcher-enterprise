package com.hle.launcher.signage

import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.util.Log
import com.hle.launcher.network.DeviceConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Starts signage and the screensaver from the home screen when their schedules say so. Signage
 * plays whenever the home screen is showing in its window; the screensaver once the home screen
 * has been idle for its schedule's minutes. Neither ever interrupts another app.
 */
class SignageController(
    context: Context,
    private val scope: CoroutineScope,
    private val library: SignageLibrary,
    private val homeVisible: StateFlow<Boolean>,
) {
    private val app = context.applicationContext
    @Volatile private var lastHomeInteraction = SystemClock.elapsedRealtime()
    @Volatile private var signageResumesAt = 0L

    /** True while signage or the screensaver is on screen. */
    val showing = MutableStateFlow(false)

    fun start() {
        scope.launch {
            while (isActive) {
                check()
                delay(CHECK_INTERVAL_MS)
            }
        }
        // Coming back to the home screen, or new schedules, are checked at once.
        scope.launch {
            combine(homeVisible, library.ready) { visible, _ -> visible }.collect { if (it) check() }
        }
    }

    /** The guest used the remote on the home screen. */
    fun homeInteraction() {
        lastHomeInteraction = SystemClock.elapsedRealtime()
    }

    /** The guest left signage with a key: give them the home screen for a while. */
    fun leftByGuest(placement: String) {
        val now = SystemClock.elapsedRealtime()
        lastHomeInteraction = now
        if (placement == MediaPlan.SIGNAGE) signageResumesAt = now + MediaPlan.SIGNAGE_RESUME_MS
    }

    /** The schedule that should be playing now for a placement, with its downloaded items. */
    fun current(placement: String): DeviceConfig.MediaSchedule? {
        val set = library.ready.value ?: return null
        return MediaPlan.active(set.schedules, placement, MediaPlan.clock(set.timeZone, System.currentTimeMillis()))
    }

    private fun check() {
        if (!homeVisible.value || showing.value) return
        val now = SystemClock.elapsedRealtime()
        val placement = when {
            current(MediaPlan.SIGNAGE) != null && now >= signageResumesAt -> MediaPlan.SIGNAGE
            MediaPlan.screensaverDue(current(MediaPlan.SCREENSAVER), now - lastHomeInteraction) -> MediaPlan.SCREENSAVER
            else -> return
        }
        scope.launch(Dispatchers.Main) {
            if (!homeVisible.value || showing.value) return@launch
            Log.i(TAG, "Starting $placement")
            runCatching {
                app.startActivity(
                    Intent(app, SignageActivity::class.java)
                        .putExtra(SignageActivity.EXTRA_PLACEMENT, placement)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
                )
            }.onFailure { Log.w(TAG, "Could not start $placement", it) }
        }
    }

    private companion object {
        const val TAG = "SignageController"
        const val CHECK_INTERVAL_MS = 15_000L
    }
}
