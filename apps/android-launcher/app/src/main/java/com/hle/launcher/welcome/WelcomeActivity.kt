package com.hle.launcher.welcome

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.util.TypedValue
import android.view.KeyEvent
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityWelcomeBinding
import com.hle.launcher.guest.GuestGreeting
import com.hle.launcher.guest.TimeGreeting
import com.hle.launcher.home.HomeMenu
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.WeatherReport
import com.hle.launcher.signage.MediaPlan
import com.hle.launcher.ui.Luxury
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.goFullScreen
import com.hle.launcher.ui.revealInOrder
import java.io.IOException
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import retrofit2.HttpException

/**
 * The hotel's welcome screen, shown when the TV is switched on: the hotel photo filling the screen,
 * the guest's name, the Wi-Fi with a QR code to join, the clock and weather, check-out and meal
 * times, and Continue to the guest menu. All of it is set in the dashboard. On power-on it can play
 * the hotel's short video (any key skips it) or music (stops when the guest continues).
 */
class WelcomeActivity : AppCompatActivity() {
    private lateinit var binding: ActivityWelcomeBinding
    private val container get() = application.container
    private val images by lazy { container.welcomeImages }

    private var config: DeviceConfig? = null
    private var serverUrl: String = ""
    private var language: String = "en"
    private var weather: WeatherReport? = null
    private var shownPhoto: String? = null
    private var revealed = false

    private var player: ExoPlayer? = null
    private var introStop: Job? = null
    private var playIntro = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityWelcomeBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()
        playIntro = savedInstanceState == null && intent.getBooleanExtra(EXTRA_POWER_ON, false)

        binding.continueButton.setOnClickListener { finish() }
        binding.languageButton.setOnClickListener { pickLanguage() }
        binding.callButton.setOnClickListener { callReception() }
        binding.wifiIcon.setImageDrawable(MenuIcon(MenuIcon.Glyph.WIFI, ContextCompat.getColor(this, R.color.gold)))
        Luxury.display(binding.hotelName, binding.clock, binding.greeting)
        Luxury.light(binding.message, binding.weather)
        Luxury.regular(binding.date, binding.wifiScan, binding.wifiDetails, binding.wifiTitle)
        Luxury.medium(binding.roomLabel, binding.continueButton, binding.callButton, binding.languageButton)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (player != null) stopIntro() else finish()
            }
        })

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch {
                    combine(container.credentials.credentials, container.guestConfig.config, container.welcomeTrigger.picked) { creds, cfg, picked ->
                        if (creds == null || cfg?.welcome == null) null else Triple(creds.serverUrl, cfg, picked)
                    }.distinctUntilChanged().collect { state ->
                        if (state == null) {
                            // The hotel switched the welcome screen off, or the TV left the hotel.
                            finish()
                        } else {
                            serverUrl = state.first
                            render(state.second)
                        }
                    }
                }
                launch {
                    container.weather.report.collect {
                        weather = it
                        renderWeather()
                    }
                }
            }
        }
        if (playIntro) {
            lifecycleScope.launch {
                val welcome = container.guestConfig.config.filterNotNull().first().welcome
                val intro = welcome?.intro ?: return@launch
                val creds = container.credentials.current() ?: return@launch
                startIntro(intro, WelcomePlan.absolute(creds.serverUrl, intro.url) ?: return@launch)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        goFullScreen()
        // The TV switched on with this screen already in front: nothing more to open.
        container.welcomeTrigger.consumePowerOn()
    }

    override fun onStop() {
        stopIntro()
        super.onStop()
    }

    /** While the power-on video plays, any key except volume skips it. */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (binding.introVideo.visibility == View.VISIBLE && event.keyCode !in VOLUME_KEYS) {
            if (event.action == KeyEvent.ACTION_UP) stopIntro()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    // ---- Content ----

    private fun render(cfg: DeviceConfig) {
        config = cfg
        val welcome = cfg.welcome ?: return
        val hotel = cfg.hotel
        val guest = cfg.guest
        val stayKey = WelcomePlan.stayKey(guest)
        language = WelcomePlan.language(welcome.languages, container.welcomeTrigger.languageFor(stayKey), guest?.language, Locale.getDefault().toLanguageTag())
        val fallback = welcome.languages.firstOrNull() ?: hotel?.defaultLanguage ?: "en"
        val label = { key: String -> WelcomePlan.label(welcome, language, key) }

        showPhoto(WelcomePlan.absolute(serverUrl, welcome.photoUrl))

        // Top bar.
        binding.hotelName.text = hotel?.name.orEmpty()
        val logoUrl = WelcomePlan.absolute(serverUrl, hotel?.logoUrl)
        if (logoUrl != null) {
            lifecycleScope.launch {
                val bitmap = container.logoLoader.load(logoUrl)
                binding.logo.setImageBitmap(bitmap)
                binding.logo.visibility = if (bitmap != null) View.VISIBLE else View.GONE
                binding.hotelName.visibility = if (bitmap != null) View.GONE else View.VISIBLE
            }
        } else {
            binding.logo.visibility = View.GONE
            binding.hotelName.visibility = View.VISIBLE
        }
        binding.clock.timeZone = hotel?.timezone
        binding.date.timeZone = hotel?.timezone
        binding.clockBlock.visibility = if (welcome.showClock) View.VISIBLE else View.GONE
        renderWeather()
        binding.languageButton.visibility = if (welcome.languageSwitcher) View.VISIBLE else View.GONE
        binding.languageButton.text = languageName(language)

        // Greeting: "Good evening · Room 204" in gold, then the guest's name, large.
        val now = MediaPlan.clock(hotel?.timezone ?: java.util.TimeZone.getDefault().id, System.currentTimeMillis())
        val room = cfg.room?.number?.takeIf { welcome.showRoomNumber }
        binding.roomLabel.text = listOfNotNull(TimeGreeting.format(language, now.minute), room?.let { "${label("room")} $it" }).joinToString("  ·  ")
        binding.roomLabel.visibility = View.VISIBLE
        // "Check-out tomorrow, 11:00" in gold on the last two days, in place of the plain check-out chip.
        val checkOutNote = TimeGreeting.checkOut(language, now.date, guest?.departureDate, welcome.checkOutTime ?: hotel?.checkOutTime)
        val name = guest?.name?.takeIf { welcome.showGuestName && it.isNotBlank() }
        binding.greeting.text = name?.let { GuestGreeting.format(language, it) } ?: label("welcome")
        val message = hotel?.let { WelcomePlan.translate(it.welcomeMessages, language, fallback) }.orEmpty()
        binding.message.text = message
        binding.message.visibility = if (message.isNotEmpty()) View.VISIBLE else View.GONE

        renderChips(welcome, label, fallback, checkOutNote)
        renderWifi(welcome, label)

        binding.callButton.text = label("callReception")
        binding.callButton.visibility = if (welcome.reception?.callButton == true) View.VISIBLE else View.GONE
        binding.continueButton.text = label("continue")
        if (currentFocus == null) binding.continueButton.requestFocus()
        if (!revealed) {
            revealed = true
            revealInOrder(listOf(binding.topBar, binding.roomLabel, binding.goldRule, binding.greeting, binding.message, binding.chips, binding.wifiPanel, binding.bottomBar))
        }
    }

    /** Check-out and meal times as small frosted chips under the greeting. */
    private fun renderChips(welcome: DeviceConfig.Welcome, label: (String) -> String, fallback: String, checkOutNote: String?) {
        binding.chips.removeAllViews()
        val chips = buildList {
            if (checkOutNote != null) add(checkOutNote) else welcome.checkOutTime?.let { add("${label("checkOut")}  $it") }
            for ((key, meal) in HomeMenu.meals(welcome)) {
                val note = WelcomePlan.translate(meal.note, language, fallback)
                add("${label(key)}  ${meal.startTime}–${meal.endTime}" + if (note.isNotEmpty()) "  ·  $note" else "")
            }
        }
        for (text in chips.take(MAX_CHIPS)) {
            binding.chips.addView(
                TextView(this).apply {
                    this.text = text
                    setTextColor(ContextCompat.getColor(this@WelcomeActivity, if (text == checkOutNote) R.color.gold_light else R.color.ivory))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                    letterSpacing = 0.03f
                    typeface = Luxury.regular(this@WelcomeActivity)
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                    background = ContextCompat.getDrawable(this@WelcomeActivity, R.drawable.glass_card)
                    val padH = dp(18)
                    val padV = dp(10)
                    setPadding(padH, padV, padH, padV)
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(12) }
                },
            )
        }
        binding.chips.visibility = if (chips.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun renderWifi(welcome: DeviceConfig.Welcome, label: (String) -> String) {
        val wifi = welcome.wifi
        binding.wifiPanel.visibility = if (wifi != null) View.VISIBLE else View.GONE
        if (wifi == null) return
        binding.wifiTitle.text = label("wifi")
        binding.wifiDetails.text = listOfNotNull(
            "${label("network")}: ${wifi.ssid}",
            wifi.password.takeIf { it.isNotEmpty() }?.let { "${label("password")}: $it" },
        ).joinToString("\n")
        val qr = if (wifi.showQr) qrBitmap(wifi.qrPayload) else null
        binding.wifiQr.setImageBitmap(qr)
        binding.wifiQrFrame.visibility = if (qr != null) View.VISIBLE else View.GONE
        binding.wifiScan.text = label("scanToConnect")
        binding.wifiScan.visibility = if (qr != null) View.VISIBLE else View.GONE
        // The QR code carries the network and password; they are written out only when there is no QR.
        binding.wifiDetails.visibility = if (qr == null) View.VISIBLE else View.GONE
    }

    /**
     * The hotel photo, whole: never cropped or zoomed. A photo of another shape than the TV sits
     * over a soft blur of itself (WallpaperLoader).
     */
    private fun showPhoto(url: String?) {
        if (url == shownPhoto) return
        shownPhoto = url
        if (url == null) {
            binding.photo.setImageDrawable(null)
            return
        }
        lifecycleScope.launch {
            val file = images.file(url)
            val metrics = resources.displayMetrics
            val bitmap = file?.let { container.wallpaperLoader.decode(it, metrics.widthPixels, metrics.heightPixels) }
            binding.photo.setImageBitmap(bitmap)
            if (bitmap != null) {
                binding.photo.alpha = 0f
                binding.photo.animate().alpha(1f).setDuration(1_200L).start()
            }
        }
    }

    // ---- Weather ----

    private fun renderWeather() {
        val welcome = config?.welcome
        val shown = welcome?.weather
        val report = weather
        if (welcome == null || shown == null || report == null) {
            binding.weather.visibility = View.GONE
            return
        }
        val unit = if (report.unit == "fahrenheit") "°F" else "°"
        val condition = WelcomePlan.label(welcome, language, "weather_${report.condition}")
        binding.weather.text = "${WelcomePlan.weatherSymbol(report.condition)}  ${report.temperature}$unit"
        binding.weather.contentDescription = listOfNotNull(condition, shown.locationName.ifBlank { null }).joinToString(", ")
        binding.weather.visibility = View.VISIBLE
    }

    // ---- Actions ----

    private fun pickLanguage() {
        val welcome = config?.welcome ?: return
        val codes = welcome.languages
        val names = codes.map(::languageName).toTypedArray()
        AlertDialog.Builder(this)
            .setTitle(WelcomePlan.label(welcome, language, "language"))
            .setSingleChoiceItems(names, codes.indexOf(language).coerceAtLeast(0)) { dialog, which ->
                container.welcomeTrigger.pick(WelcomePlan.stayKey(config?.guest), codes[which])
                dialog.dismiss()
            }
            .show()
    }

    private fun callReception() {
        val welcome = config?.welcome ?: return
        binding.callButton.isEnabled = false
        lifecycleScope.launch {
            Toast.makeText(this@WelcomeActivity, requestReceptionCall(this@WelcomeActivity, welcome, language), Toast.LENGTH_LONG).show()
            // Guests press buttons twice; the server keeps one request open anyway.
            delay(CALL_COOLDOWN_MS)
            binding.callButton.isEnabled = true
        }
    }

    // ---- Power-on video or music ----

    private fun startIntro(intro: DeviceConfig.Welcome.Intro, url: String) {
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        val video = intro.mode == "video"
        player = ExoPlayer.Builder(this).build().also {
            it.volume = WelcomePlan.introVolume(intro)
            it.repeatMode = if (video) Player.REPEAT_MODE_OFF else Player.REPEAT_MODE_ONE
            it.addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(state: Int) {
                    if (state == Player.STATE_ENDED) stopIntro()
                }

                override fun onPlayerError(error: PlaybackException) {
                    Log.w(TAG, "Power-on ${intro.mode} cannot play: ${error.errorCodeName}")
                    stopIntro()
                }
            })
            if (video) {
                binding.introVideo.player = it
                binding.introVideo.visibility = View.VISIBLE
            }
            it.setMediaItem(MediaItem.fromUri(url))
            it.prepare()
            it.play()
        }
        introStop = lifecycleScope.launch {
            delay(WelcomePlan.introMillis(intro))
            stopIntro()
        }
    }

    private fun stopIntro() {
        introStop?.cancel()
        introStop = null
        binding.introVideo.player = null
        binding.introVideo.visibility = View.GONE
        player?.release()
        player = null
    }

    // ---- Helpers ----

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun qrBitmap(payload: String): Bitmap? = runCatching {
        val size = resources.getDimensionPixelSize(R.dimen.welcome_qr_size)
        val matrix = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, size, size, mapOf(EncodeHintType.MARGIN to 0))
        val pixels = IntArray(matrix.width * matrix.height) { i -> if (matrix.get(i % matrix.width, i / matrix.width)) Color.BLACK else Color.WHITE }
        Bitmap.createBitmap(pixels, matrix.width, matrix.height, Bitmap.Config.RGB_565)
    }.getOrNull()

    private fun languageName(code: String): String {
        val locale = Locale.forLanguageTag(code)
        return locale.getDisplayName(locale).replaceFirstChar { it.titlecase(locale) }.ifEmpty { code }
    }

    companion object {
        /** Opened because the TV was switched on: plays the power-on video or music. */
        const val EXTRA_POWER_ON = "power_on"
        private const val TAG = "WelcomeActivity"
        private const val CALL_COOLDOWN_MS = 10_000L
        private const val MAX_CHIPS = 3
        private val VOLUME_KEYS = setOf(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE)

        fun intent(context: Context, powerOn: Boolean): Intent =
            Intent(context, WelcomeActivity::class.java).putExtra(EXTRA_POWER_ON, powerOn)
    }
}

/**
 * Asks reception to call the room back. Returns what to tell the guest, in their language where
 * the server has the words.
 */
suspend fun requestReceptionCall(context: Context, welcome: DeviceConfig.Welcome, language: String): String {
    val container = (context.applicationContext as android.app.Application).container
    return try {
        val c = container.credentials.current() ?: throw IOException("Not enrolled")
        val result = container.apiClientFactory.platformApi(c.serverUrl).receptionCall("Device ${c.deviceId}:${c.secret}")
        WelcomePlan.label(welcome, language, if (result.status == "pending") "callPending" else "callRequested")
    } catch (e: CancellationException) {
        throw e
    } catch (e: IOException) {
        Log.w("ReceptionCall", "Reception call request failed: ${e.message}")
        context.getString(R.string.welcome_call_failed)
    } catch (e: HttpException) {
        Log.w("ReceptionCall", "Reception call request refused with HTTP ${e.code()}")
        context.getString(R.string.welcome_call_failed)
    } catch (e: RuntimeException) {
        Log.w("ReceptionCall", "Reception call response could not be read", e)
        context.getString(R.string.welcome_call_failed)
    }
}
