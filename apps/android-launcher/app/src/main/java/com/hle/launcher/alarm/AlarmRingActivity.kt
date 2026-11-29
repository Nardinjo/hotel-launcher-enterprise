package com.hle.launcher.alarm

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.util.Log
import android.view.View
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityAlarmRingBinding
import com.hle.launcher.guest.GuestGreeting
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.goFullScreen
import com.hle.launcher.welcome.WelcomePlan
import java.util.Locale
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * The wake-up alarm ringing: wakes the TV, plays the hotel's alarm music (or a soft chime) rising
 * from quiet, and shows the time, a good-morning greeting and the weather. Snooze rings again after
 * the hotel's snooze time; Stop, Back or the ring time running out ends it.
 */
class AlarmRingActivity : AppCompatActivity() {
    private lateinit var binding: ActivityAlarmRingBinding
    private val container get() = application.container
    private var player: ExoPlayer? = null
    private var ramp: Job? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var restoreVolume: Int? = null
    private var settings = DeviceConfig.Welcome.Alarm()
    private var usedFallback = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        showOverStandby()
        binding = ActivityAlarmRingBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()
        showing = true

        val alarmId = intent.getStringExtra(EXTRA_ALARM).orEmpty()
        val date = intent.getStringExtra(EXTRA_DATE).orEmpty()
        if (alarmId.isEmpty()) {
            finish()
            return
        }
        if (savedInstanceState == null) container.wakeUp.ringing(alarmId, date)

        binding.icon.setImageDrawable(MenuIcon(MenuIcon.Glyph.ALARM, Color.WHITE))
        binding.stopButton.setOnClickListener { finish() }
        binding.snoozeButton.setOnClickListener {
            container.wakeUp.snooze(alarmId, date, settings.snoozeMinutes)
            finish()
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = finish()
        })
        binding.snoozeButton.requestFocus()

        lifecycleScope.launch {
            val cfg = container.guestConfig.config.first()
            val welcome = cfg?.welcome
            settings = welcome?.alarm ?: DeviceConfig.Welcome.Alarm()
            val serverUrl = container.credentials.current()?.serverUrl.orEmpty()
            render(cfg, welcome, serverUrl)
            startSound(WelcomePlan.absolute(serverUrl, settings.soundUrl))
            delay(settings.ringMinutes.coerceIn(1, 30) * 60_000L)
            finish()
        }
    }

    override fun onDestroy() {
        stopSound()
        wakeLock?.let { if (it.isHeld) it.release() }
        showing = false
        super.onDestroy()
    }

    private fun render(cfg: DeviceConfig?, welcome: DeviceConfig.Welcome?, serverUrl: String) {
        val language = if (welcome == null) Locale.getDefault().language
        else WelcomePlan.language(welcome.languages, container.welcomeTrigger.languageFor(WelcomePlan.stayKey(cfg?.guest)), cfg?.guest?.language, Locale.getDefault().toLanguageTag())
        val label = { key: String -> if (welcome != null) WelcomePlan.label(welcome, language, key) else WelcomePlan.english(key) }
        binding.clock.timeZone = cfg?.hotel?.timezone
        val name = cfg?.guest?.name?.takeIf { it.isNotBlank() }?.substringBefore(' ')
        binding.greeting.text = listOfNotNull(label("goodMorning"), name).joinToString(", ")
        binding.snoozeButton.text = "${label("snooze")} · ${settings.snoozeMinutes} min"
        binding.stopButton.text = label("stop")
        val report = container.weather.report.value
        if (welcome?.weather != null && report != null) {
            val unit = if (report.unit == "fahrenheit") "°F" else "°"
            binding.weather.text = "${WelcomePlan.weatherSymbol(report.condition)}  ${report.temperature}$unit  ·  ${label("weather_${report.condition}")}"
            binding.weather.visibility = View.VISIBLE
        }
        val photo = WelcomePlan.absolute(serverUrl, welcome?.photoUrl) ?: return
        lifecycleScope.launch {
            val file = container.welcomeImages.file(photo)
            val metrics = resources.displayMetrics
            binding.photo.setImageBitmap(file?.let { container.wallpaperLoader.decode(it, metrics.widthPixels, metrics.heightPixels) })
        }
    }

    // ---- Waking the TV ----

    @SuppressLint("WakelockTimeout")
    @Suppress("DEPRECATION")
    private fun showOverStandby() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // FULL_WAKE_LOCK with ACQUIRE_CAUSES_WAKEUP is still what wakes most TV panels from standby.
        val power = getSystemService(PowerManager::class.java)
        wakeLock = power?.newWakeLock(PowerManager.FULL_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "hle:wake-up-alarm")
        wakeLock?.acquire(31 * 60_000L)
    }

    // ---- Sound ----

    private fun startSound(hotelSound: String?) {
        // A muted or quiet TV must still wake the guest: raise the volume to the hotel's level while ringing.
        val audio = getSystemService(AudioManager::class.java)
        if (audio != null) {
            val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val current = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
            val target = (max * settings.volumePercent.coerceIn(10, 100) / 100f).toInt().coerceAtLeast(1)
            if (current < target) {
                restoreVolume = current
                runCatching { audio.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0) }
            }
            runCatching { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0) }
        }
        val uri = hotelSound?.let(Uri::parse) ?: Uri.fromFile(AlarmTone.file(cacheDir))
        player = ExoPlayer.Builder(this).build().also { p ->
            p.setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), false)
            p.repeatMode = Player.REPEAT_MODE_ONE
            p.volume = AlarmPlan.rampVolume(0)
            p.addListener(object : Player.Listener {
                override fun onPlayerError(error: PlaybackException) {
                    Log.w(TAG, "Alarm sound cannot play: ${error.errorCodeName}")
                    // The hotel's music cannot be reached (no network in the morning?): the chime is on the TV.
                    if (!usedFallback) {
                        usedFallback = true
                        p.setMediaItem(MediaItem.fromUri(Uri.fromFile(AlarmTone.file(cacheDir))))
                        p.prepare()
                        p.play()
                    }
                }
            })
            p.setMediaItem(MediaItem.fromUri(uri))
            p.prepare()
            p.play()
        }
        val started = System.currentTimeMillis()
        ramp = lifecycleScope.launch {
            while (isActive) {
                player?.volume = AlarmPlan.rampVolume(System.currentTimeMillis() - started)
                delay(500L)
            }
        }
    }

    private fun stopSound() {
        ramp?.cancel()
        player?.release()
        player = null
        restoreVolume?.let { v ->
            getSystemService(AudioManager::class.java)?.let { runCatching { it.setStreamVolume(AudioManager.STREAM_MUSIC, v, 0) } }
        }
        restoreVolume = null
    }

    companion object {
        private const val TAG = "AlarmRing"
        private const val EXTRA_ALARM = "alarm_id"
        private const val EXTRA_DATE = "date"

        /** While the alarm shows, switching the TV on must not jump to the home screen. */
        @Volatile
        var showing = false
            private set

        fun intent(context: Context, alarmId: String, date: String): Intent =
            Intent(context, AlarmRingActivity::class.java)
                .putExtra(EXTRA_ALARM, alarmId)
                .putExtra(EXTRA_DATE, date)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
}
