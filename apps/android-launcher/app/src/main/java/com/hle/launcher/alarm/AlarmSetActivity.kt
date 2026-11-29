package com.hle.launcher.alarm

import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityAlarmSetBinding
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.signage.MediaPlan
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.goFullScreen
import com.hle.launcher.ui.revealInOrder
import com.hle.launcher.welcome.WelcomePlan
import java.io.IOException
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import retrofit2.HttpException

/**
 * Setting the room's wake-up alarm with the remote. Arrows up and down change the hours or the
 * minutes (in steps of five), left and right move between them; Once or Every day, then Save.
 * The alarm is kept by the hotel, so reception sees it and every TV in the room rings.
 */
class AlarmSetActivity : AppCompatActivity() {
    private lateinit var binding: ActivityAlarmSetBinding
    private val container get() = application.container
    private var time = DEFAULT_TIME
    private var repeatDaily = false
    private var touched = false
    private var welcome: DeviceConfig.Welcome? = null
    private var language = "en"
    private var busy = false
    private var shownPhoto: String? = null
    private var revealed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityAlarmSetBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()
        binding.icon.setImageDrawable(MenuIcon(MenuIcon.Glyph.ALARM, Color.WHITE))
        binding.backButton.setOnClickListener { finish() }
        binding.saveButton.setOnClickListener { save() }
        binding.offButton.setOnClickListener { turnOff() }
        binding.onceButton.setOnClickListener { pickRepeat(false) }
        binding.dailyButton.setOnClickListener { pickRepeat(true) }
        binding.hours.setOnKeyListener { _, keyCode, event -> step(keyCode, event, hours = 1) }
        binding.minutes.setOnKeyListener { _, keyCode, event -> step(keyCode, event, minutes = MINUTE_STEP) }
        renderTime()
        binding.hours.requestFocus()

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                combine(container.guestConfig.config, container.credentials.credentials, container.welcomeTrigger.picked) { cfg, creds, _ -> cfg to creds?.serverUrl.orEmpty() }
                    .collect { (cfg, serverUrl) -> render(cfg, serverUrl) }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        goFullScreen()
    }

    private fun label(key: String): String = welcome?.let { WelcomePlan.label(it, language, key) } ?: WelcomePlan.english(key)

    private fun render(cfg: DeviceConfig?, serverUrl: String) {
        val w = cfg?.welcome
        if (cfg == null || w?.alarm == null) {
            finish()
            return
        }
        welcome = w
        language = WelcomePlan.language(w.languages, container.welcomeTrigger.languageFor(WelcomePlan.stayKey(cfg.guest)), cfg.guest?.language, Locale.getDefault().toLanguageTag())
        val alarm = cfg.wakeUpAlarm
        if (!touched && alarm != null) {
            time = alarm.time
            repeatDaily = alarm.repeatDaily
        }
        binding.title.text = label("wakeUp")
        binding.status.text = if (alarm == null) label("noAlarm")
        else {
            val today = MediaPlan.clock(cfg.hotel?.timezone ?: java.util.TimeZone.getDefault().id, System.currentTimeMillis()).date
            val day = when (alarm.date) {
                today -> label("today")
                AlarmPlan.addDays(today, 1) -> label("tomorrow")
                else -> alarm.date
            }
            "${label("alarmSetFor")} ${alarm.time} · " + if (alarm.repeatDaily) label("everyDay") else day
        }
        binding.onceButton.text = label("once")
        binding.dailyButton.text = label("everyDay")
        binding.saveButton.text = label("setAlarm")
        binding.offButton.text = label("cancelAlarm")
        binding.offButton.visibility = if (alarm != null) View.VISIBLE else View.GONE
        binding.backButton.text = label("back")
        renderTime()
        showPhoto(WelcomePlan.absolute(serverUrl, w.photoUrl))
        if (!revealed) {
            revealed = true
            revealInOrder(listOf(binding.header, binding.status, binding.picker, binding.bottomBar))
        }
    }

    private fun renderTime() {
        binding.hours.text = time.substringBefore(':')
        binding.minutes.text = time.substringAfter(':')
        binding.onceButton.isSelected = !repeatDaily
        binding.dailyButton.isSelected = repeatDaily
    }

    private fun step(keyCode: Int, event: KeyEvent, hours: Int = 0, minutes: Int = 0): Boolean {
        val sign = when (keyCode) {
            KeyEvent.KEYCODE_DPAD_UP -> 1
            KeyEvent.KEYCODE_DPAD_DOWN -> -1
            else -> return false
        }
        if (event.action == KeyEvent.ACTION_DOWN) {
            touched = true
            time = if (minutes != 0) {
                // Snap to the step first, so 06:47 goes to 06:50 or 06:45.
                val m = time.substringAfter(':').toIntOrNull() ?: 0
                val snapped = if (m % minutes == 0) sign * minutes else if (sign > 0) minutes - m % minutes else -(m % minutes)
                AlarmPlan.shift(time, minutes = snapped)
            } else {
                AlarmPlan.shift(time, hours = sign * hours)
            }
            renderTime()
        }
        return true
    }

    private fun pickRepeat(daily: Boolean) {
        touched = true
        repeatDaily = daily
        renderTime()
    }

    private fun save() {
        if (busy) return
        busy = true
        lifecycleScope.launch {
            try {
                val alarm = container.wakeUp.set(time, repeatDaily)
                container.guestConfig.refresh()
                Toast.makeText(this@AlarmSetActivity, "${label("alarmSetFor")} ${alarm.time}", Toast.LENGTH_LONG).show()
                finish()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failed(e)
            } finally {
                busy = false
            }
        }
    }

    private fun turnOff() {
        if (busy) return
        busy = true
        lifecycleScope.launch {
            try {
                container.wakeUp.clear()
                container.guestConfig.refresh()
                Toast.makeText(this@AlarmSetActivity, label("noAlarm"), Toast.LENGTH_LONG).show()
                finish()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failed(e)
            } finally {
                busy = false
            }
        }
    }

    private fun failed(e: Exception) {
        when (e) {
            is IOException, is HttpException -> Log.w(TAG, "Alarm change failed: ${e.message}")
            else -> Log.w(TAG, "Alarm change failed", e)
        }
        Toast.makeText(this, getString(R.string.alarm_failed), Toast.LENGTH_LONG).show()
    }

    private fun showPhoto(url: String?) {
        if (url == shownPhoto || url == null) return
        shownPhoto = url
        lifecycleScope.launch {
            val file = container.welcomeImages.file(url)
            val metrics = resources.displayMetrics
            binding.photo.setImageBitmap(file?.let { container.wallpaperLoader.decode(it, metrics.widthPixels / 2, metrics.heightPixels / 2) })
        }
    }

    private companion object {
        const val TAG = "AlarmSet"
        const val DEFAULT_TIME = "07:00"
        const val MINUTE_STEP = 5
    }
}
