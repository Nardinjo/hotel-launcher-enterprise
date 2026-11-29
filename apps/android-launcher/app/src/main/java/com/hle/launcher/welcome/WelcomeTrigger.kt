package com.hle.launcher.welcome

import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.SystemClock
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** The language a guest picked on the welcome screen, for one stay. */
data class PickedLanguage(val stayKey: String?, val language: String)

/**
 * Notices when the TV is switched on, so the home screen can open the welcome screen, and remembers
 * which stay it was shown for and the language the guest picked.
 */
class WelcomeTrigger(app: Application) {
    private val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Starting the launcher's process counts as switching on: it happens at boot. */
    @Volatile
    private var poweredOnAt: Long? = SystemClock.elapsedRealtime()

    private val _picked = MutableStateFlow(
        prefs.getString(KEY_LANGUAGE, null)?.let { PickedLanguage(prefs.getString(KEY_LANGUAGE_STAY, null), it) },
    )
    val picked: StateFlow<PickedLanguage?> = _picked

    init {
        // SCREEN_ON is only sent to receivers registered at run time. It is a protected system
        // broadcast, so exporting the receiver lets nobody else trigger it.
        ContextCompat.registerReceiver(
            app,
            object : BroadcastReceiver() {
                override fun onReceive(context: Context, intent: Intent) {
                    if (intent.action == Intent.ACTION_SCREEN_ON) poweredOnAt = SystemClock.elapsedRealtime()
                }
            },
            IntentFilter(Intent.ACTION_SCREEN_ON),
            ContextCompat.RECEIVER_EXPORTED,
        )
    }

    /**
     * Whether the TV was switched on in the last few minutes and nothing has answered that yet.
     * Answers once: the next call is false until the TV is switched on again.
     */
    fun consumePowerOn(): Boolean {
        val at = poweredOnAt ?: return false
        poweredOnAt = null
        return SystemClock.elapsedRealtime() - at <= POWER_ON_WINDOW_MS
    }

    /** The stay the welcome screen was last shown for (null for a vacant room). */
    val lastShownStay: String? get() = prefs.getString(KEY_SHOWN_STAY, null)

    fun shown(stayKey: String?) {
        prefs.edit().putString(KEY_SHOWN_STAY, stayKey).apply()
    }

    /** The guest's pick, while it is still the same stay. */
    fun languageFor(stayKey: String?): String? = _picked.value?.takeIf { it.stayKey == stayKey }?.language

    fun pick(stayKey: String?, language: String) {
        prefs.edit().putString(KEY_LANGUAGE, language).putString(KEY_LANGUAGE_STAY, stayKey).apply()
        _picked.value = PickedLanguage(stayKey, language)
    }

    private companion object {
        const val PREFS = "welcome"
        const val KEY_SHOWN_STAY = "shown_stay"
        const val KEY_LANGUAGE = "language"
        const val KEY_LANGUAGE_STAY = "language_stay"
        /** A home screen that opens later than this after switching on was opened by the guest, not by the power button. */
        const val POWER_ON_WINDOW_MS = 3 * 60_000L
    }
}
