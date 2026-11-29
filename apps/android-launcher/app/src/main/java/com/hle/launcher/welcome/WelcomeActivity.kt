package com.hle.launcher.welcome

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.widget.ImageView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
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
import com.hle.launcher.databinding.ItemWelcomeMenuBinding
import com.hle.launcher.databinding.ItemWelcomePromotionBinding
import com.hle.launcher.databinding.ItemWelcomeTileBinding
import com.hle.launcher.guest.GuestGreeting
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.WeatherReport
import com.hle.launcher.signage.MediaPlan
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
 * The hotel's welcome screen: shown when the TV is switched on, and from "Hotel guide" on the home
 * screen. Photo, greeting, Wi-Fi with a QR code, clock and weather, check-out and breakfast,
 * reception, quick tiles, today's offers and a language switcher; all set in the dashboard. On power-on
 * it can play the hotel's short video (any key skips it) or music (stops when the guest continues).
 */
class WelcomeActivity : AppCompatActivity() {
    private lateinit var binding: ActivityWelcomeBinding
    private val container get() = application.container
    private val images by lazy { container.welcomeImages }

    private var config: DeviceConfig? = null
    private var serverUrl: String = ""
    private var language: String = "en"
    private var weather: WeatherReport? = null
    private var openTile: DeviceConfig.Welcome.Tile? = null

    private var player: ExoPlayer? = null
    private var introStop: Job? = null
    private var playIntro = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityWelcomeBinding.inflate(layoutInflater)
        setContentView(binding.root)
        playIntro = savedInstanceState == null && intent.getBooleanExtra(EXTRA_POWER_ON, false)

        binding.continueButton.setOnClickListener { finish() }
        binding.detailBack.setOnClickListener { closeTile() }
        binding.languageButton.setOnClickListener { pickLanguage() }
        binding.callButton.setOnClickListener { callReception() }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    binding.detail.visibility == View.VISIBLE -> closeTile()
                    player != null -> stopIntro()
                    else -> finish()
                }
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
                launch { refreshWeather() }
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

        // Photo behind everything, darkened so the text reads.
        loadImage(binding.photo, WelcomePlan.absolute(serverUrl, welcome.photoUrl), full = true)
        binding.scrim.visibility = if (welcome.photoUrl != null) View.VISIBLE else View.GONE

        // Top bar.
        binding.hotelName.text = hotel?.name.orEmpty()
        val logoUrl = WelcomePlan.absolute(serverUrl, hotel?.logoUrl)
        if (logoUrl != null) {
            lifecycleScope.launch {
                val bitmap = container.logoLoader.load(logoUrl)
                binding.logo.setImageBitmap(bitmap)
                binding.logo.visibility = if (bitmap != null) View.VISIBLE else View.GONE
            }
        } else {
            binding.logo.visibility = View.GONE
        }
        binding.clock.timeZone = hotel?.timezone
        binding.clock.visibility = if (welcome.showClock) View.VISIBLE else View.GONE
        renderWeather()
        binding.languageButton.visibility = if (welcome.languageSwitcher) View.VISIBLE else View.GONE
        binding.languageButton.text = "${label("language")}: ${languageName(language)}"

        // Greeting.
        val room = cfg.room?.number?.takeIf { welcome.showRoomNumber }
        binding.roomLabel.text = room?.let { "${label("room")} $it" }
        binding.roomLabel.visibility = if (room != null) View.VISIBLE else View.GONE
        val name = guest?.name?.takeIf { welcome.showGuestName && it.isNotBlank() }
        binding.greeting.text = name?.let { GuestGreeting.format(language, it) } ?: label("welcome")
        val message = hotel?.let { WelcomePlan.translate(it.welcomeMessages, language, fallback) }.orEmpty()
        binding.message.text = message
        binding.message.visibility = if (message.isNotEmpty()) View.VISIBLE else View.GONE

        // Check-out and breakfast.
        val details = listOfNotNull(
            welcome.checkOutTime?.let { "${label("checkOut")}: $it" },
            welcome.breakfast?.let { b ->
                val note = WelcomePlan.translate(b.note, language, fallback)
                "${label("breakfast")}: ${b.startTime}–${b.endTime}" + if (note.isNotEmpty()) " · $note" else ""
            },
        )
        binding.stayDetails.text = details.joinToString("\n")
        binding.stayDetails.visibility = if (details.isEmpty()) View.GONE else View.VISIBLE

        // Reception.
        val reception = welcome.reception
        val line = reception?.let { WelcomePlan.receptionLine(it, label("dial"), label("extension")) }
        binding.receptionLine.text = line?.let { "${label("reception")}: $it" }
        binding.receptionLine.visibility = if (line != null) View.VISIBLE else View.GONE
        binding.callButton.text = label("callReception")
        binding.callButton.visibility = if (reception?.callButton == true) View.VISIBLE else View.GONE

        renderWifi(welcome, label)
        renderOffers(welcome, fallback, label, hotel?.timezone)
        renderTiles(welcome)

        binding.continueButton.text = label("continue")
        binding.detailBack.text = label("back")
        openTile?.let { open -> welcome.tiles.firstOrNull { it.id == open.id }?.let(::showTile) ?: closeTile() }
        if (currentFocus == null) binding.continueButton.requestFocus()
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
        binding.wifiQr.visibility = if (qr != null) View.VISIBLE else View.GONE
        binding.wifiScan.text = label("scanToConnect")
        binding.wifiScan.visibility = if (qr != null) View.VISIBLE else View.GONE
    }

    private fun renderOffers(welcome: DeviceConfig.Welcome, fallback: String, label: (String) -> String, timezone: String?) {
        val clock = MediaPlan.clock(timezone ?: java.util.TimeZone.getDefault().id, System.currentTimeMillis())
        val today = WelcomePlan.promotionsForDay(welcome.promotions, clock).take(MAX_OFFERS)
        binding.offersTitle.text = label("todaysOffers")
        binding.offersTitle.visibility = if (today.isEmpty()) View.GONE else View.VISIBLE
        binding.offers.removeAllViews()
        val inflater = LayoutInflater.from(this)
        for (p in today) {
            val item = ItemWelcomePromotionBinding.inflate(inflater, binding.offers, false)
            val hours = WelcomePlan.hours(p.startTime, p.endTime)
            item.title.text = WelcomePlan.translate(p.title, language, fallback) + (hours?.let { "  ·  $it" } ?: "")
            val body = WelcomePlan.translate(p.body, language, fallback)
            item.body.text = body
            item.body.visibility = if (body.isEmpty()) View.GONE else View.VISIBLE
            loadImage(item.image, WelcomePlan.absolute(serverUrl, p.imageUrl), full = false)
            binding.offers.addView(item.root)
        }
    }

    private fun renderTiles(welcome: DeviceConfig.Welcome) {
        val hadFocus = binding.tiles.hasFocus()
        binding.tiles.removeAllViews()
        val inflater = LayoutInflater.from(this)
        for (tile in welcome.tiles) {
            val item = ItemWelcomeTileBinding.inflate(inflater, binding.tiles, false)
            val title = tileTitle(tile)
            item.title.text = title
            item.root.contentDescription = title
            loadImage(item.image, WelcomePlan.absolute(serverUrl, tile.imageUrl), full = false)
            item.root.setOnClickListener { showTile(tile) }
            binding.tiles.addView(item.root)
        }
        if (hadFocus) binding.continueButton.requestFocus()
    }

    private fun tileTitle(tile: DeviceConfig.Welcome.Tile): String =
        WelcomePlan.translate(tile.title, language, config?.welcome?.languages?.firstOrNull() ?: language)

    private fun showTile(tile: DeviceConfig.Welcome.Tile) {
        openTile = tile
        val fallback = config?.welcome?.languages?.firstOrNull() ?: language
        binding.detailTitle.text = tileTitle(tile)
        val body = WelcomePlan.translate(tile.body, language, fallback)
        binding.detailBody.text = body
        binding.detailBody.visibility = if (body.isEmpty()) View.GONE else View.VISIBLE
        loadImage(binding.detailImage, WelcomePlan.absolute(serverUrl, tile.imageUrl), full = false)
        binding.detailItems.removeAllViews()
        val inflater = LayoutInflater.from(this)
        for (i in tile.items) {
            val row = ItemWelcomeMenuBinding.inflate(inflater, binding.detailItems, false)
            row.name.text = WelcomePlan.translate(i.name, language, fallback)
            val description = WelcomePlan.translate(i.description, language, fallback)
            row.description.text = description
            row.description.visibility = if (description.isEmpty()) View.GONE else View.VISIBLE
            row.price.text = i.price
            binding.detailItems.addView(row.root)
        }
        if (binding.detail.visibility != View.VISIBLE) {
            binding.detail.visibility = View.VISIBLE
            binding.detailBack.requestFocus()
        }
    }

    private fun closeTile() {
        val closed = openTile
        openTile = null
        binding.detail.visibility = View.GONE
        val index = config?.welcome?.tiles?.indexOfFirst { it.id == closed?.id } ?: -1
        (if (index >= 0) binding.tiles.getChildAt(index) else null)?.requestFocus() ?: binding.continueButton.requestFocus()
    }

    // ---- Weather ----

    /** Every half hour while the screen shows; the server caches the forecast for all of the hotel's TVs. */
    private suspend fun refreshWeather() {
        while (true) {
            weather = fetchWeather() ?: weather
            renderWeather()
            delay(WEATHER_REFRESH_MS)
        }
    }

    private suspend fun fetchWeather(): WeatherReport? {
        val c = container.credentials.current() ?: return null
        return try {
            val response = container.apiClientFactory.platformApi(c.serverUrl).deviceWeather("Device ${c.deviceId}:${c.secret}")
            if (response.isSuccessful) response.body() else null
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            Log.w(TAG, "Weather request failed: ${e.message}")
            null
        } catch (e: RuntimeException) {
            Log.w(TAG, "Weather response could not be read", e)
            null
        }
    }

    private fun renderWeather() {
        val welcome = config?.welcome
        val shown = welcome?.weather
        val report = weather
        if (welcome == null || shown == null || report == null) {
            binding.weather.visibility = View.GONE
            return
        }
        val unit = if (report.unit == "fahrenheit") "°F" else "°C"
        val condition = WelcomePlan.label(welcome, language, "weather_${report.condition}")
        val place = shown.locationName.takeIf { it.isNotBlank() }
        binding.weather.text = listOfNotNull("${WelcomePlan.weatherSymbol(report.condition)} ${report.temperature}$unit", condition, place).joinToString("  ·  ")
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
            val message = try {
                val c = container.credentials.current() ?: throw IOException("Not enrolled")
                val result = container.apiClientFactory.platformApi(c.serverUrl).receptionCall("Device ${c.deviceId}:${c.secret}")
                WelcomePlan.label(welcome, language, if (result.status == "pending") "callPending" else "callRequested")
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                Log.w(TAG, "Reception call request failed: ${e.message}")
                getString(R.string.welcome_call_failed)
            } catch (e: HttpException) {
                Log.w(TAG, "Reception call request refused with HTTP ${e.code()}")
                getString(R.string.welcome_call_failed)
            } catch (e: RuntimeException) {
                Log.w(TAG, "Reception call response could not be read", e)
                getString(R.string.welcome_call_failed)
            }
            Toast.makeText(this@WelcomeActivity, message, Toast.LENGTH_LONG).show()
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

    private fun loadImage(view: ImageView, url: String?, full: Boolean) {
        if (url == null) {
            view.setImageDrawable(null)
            view.visibility = if (full) View.VISIBLE else View.GONE
            return
        }
        lifecycleScope.launch {
            val file = images.file(url)
            val metrics = resources.displayMetrics
            val bitmap = file?.let {
                if (full) container.wallpaperLoader.decode(it, metrics.widthPixels, metrics.heightPixels)
                else container.wallpaperLoader.decode(it, metrics.widthPixels / 3, metrics.heightPixels / 3)
            }
            view.setImageBitmap(bitmap)
            view.visibility = if (bitmap != null || full) View.VISIBLE else View.GONE
        }
    }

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
        private const val WEATHER_REFRESH_MS = 30 * 60_000L
        private const val CALL_COOLDOWN_MS = 10_000L
        private const val MAX_OFFERS = 3
        private val VOLUME_KEYS = setOf(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE)

        fun intent(context: Context, powerOn: Boolean): Intent =
            Intent(context, WelcomeActivity::class.java).putExtra(EXTRA_POWER_ON, powerOn)
    }
}
