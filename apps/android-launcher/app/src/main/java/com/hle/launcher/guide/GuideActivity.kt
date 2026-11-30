package com.hle.launcher.guide

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.util.TypedValue
import android.view.LayoutInflater
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityGuideBinding
import com.hle.launcher.databinding.ItemGuideLinkBinding
import com.hle.launcher.databinding.ItemWelcomeMenuBinding
import com.hle.launcher.home.HomeMenu
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.WeatherReport
import com.hle.launcher.ui.Luxury
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.QrCode
import com.hle.launcher.ui.MenuIcon.Glyph
import com.hle.launcher.ui.goFullScreen
import com.hle.launcher.ui.revealInOrder
import com.hle.launcher.welcome.WelcomePlan
import com.hle.launcher.welcome.requestReceptionCall
import java.util.Locale
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

/**
 * One part of the guest menu, full screen over its photo: about the hotel, information, the
 * restaurant menu with prices, spa and nearby pages (the hotel's tiles), the weather, reception and
 * the restaurant hours. Everything comes from the dashboard; arrow keys scroll long pages.
 */
class GuideActivity : AppCompatActivity() {
    private lateinit var binding: ActivityGuideBinding
    private val container get() = application.container
    private var shownPhoto: String? = null
    private var revealed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityGuideBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()
        binding.backButton.setOnClickListener { finish() }

        val section = intent.getStringExtra(EXTRA_SECTION) ?: TILE
        val tileId = intent.getStringExtra(EXTRA_TILE)
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                combine(container.guestConfig.config, container.credentials.credentials, container.welcomeTrigger.picked, container.weather.report) { cfg, creds, _, weather ->
                    Triple(cfg, creds?.serverUrl.orEmpty(), weather)
                }.collect { (cfg, serverUrl, weather) ->
                    val welcome = cfg?.welcome
                    if (cfg == null || welcome == null) {
                        finish()
                        return@collect
                    }
                    val language = WelcomePlan.language(
                        welcome.languages,
                        container.welcomeTrigger.languageFor(WelcomePlan.stayKey(cfg.guest)),
                        cfg.guest?.language,
                        Locale.getDefault().toLanguageTag(),
                    )
                    render(section, tileId, cfg, welcome, language, serverUrl, weather)
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        goFullScreen()
    }

    private fun render(section: String, tileId: String?, cfg: DeviceConfig, welcome: DeviceConfig.Welcome, language: String, serverUrl: String, weather: WeatherReport?) {
        val fallback = welcome.languages.firstOrNull() ?: language
        val label = { key: String -> WelcomePlan.label(welcome, language, key) }
        binding.backButton.text = label("back")
        binding.actionButton.visibility = View.GONE
        binding.items.removeAllViews()
        binding.links.removeAllViews()
        binding.links.visibility = View.GONE
        binding.body.visibility = View.GONE
        var photo = welcome.photoUrl

        when (section) {
            WEATHER -> {
                header(Glyph.WEATHER, label("weather"))
                if (weather == null) {
                    body(welcome.weather?.locationName.orEmpty())
                } else {
                    val unit = if (weather.unit == "fahrenheit") "°F" else "°"
                    big("${WelcomePlan.weatherSymbol(weather.condition)} ${weather.temperature}$unit", 120f)
                    line(label("weather_${weather.condition}"), 30f, Color.WHITE)
                    val range = listOfNotNull(weather.high?.let { "↑ $it$unit" }, weather.low?.let { "↓ $it$unit" }).joinToString("    ")
                    if (range.isNotEmpty()) line(range, 24f, softColor())
                    welcome.weather?.locationName?.takeIf { it.isNotBlank() }?.let { line(it, 20f, softColor()) }
                }
            }
            RECEPTION -> {
                header(Glyph.RECEPTION, label("reception"))
                val reception = welcome.reception
                val dial = reception?.let { WelcomePlan.receptionLine(it, label("dial"), label("extension")) }
                if (dial != null) big(dial, 48f)
                cfg.hotel?.name?.let { line(it, 22f, softColor()) }
                if (reception?.callButton == true) {
                    binding.actionButton.text = label("callReception")
                    binding.actionButton.visibility = View.VISIBLE
                    binding.actionButton.setOnClickListener { callReception(welcome, language) }
                }
            }
            MEALS -> {
                header(Glyph.CLOCK, label("mealTimes"))
                for ((key, meal) in HomeMenu.meals(welcome)) {
                    timeRow(label(key), "${meal.startTime} – ${meal.endTime}", WelcomePlan.translate(meal.note, language, fallback))
                }
                welcome.checkOutTime?.let { timeRow(label("checkOut"), it, "") }
            }
            else -> {
                val tile = welcome.tiles.firstOrNull { it.id == tileId }
                if (tile == null) {
                    finish()
                    return
                }
                header(glyphOf(tile.kind), WelcomePlan.translate(tile.title, language, fallback))
                body(WelcomePlan.translate(tile.body, language, fallback))
                val inflater = LayoutInflater.from(this)
                for (i in tile.items) {
                    val row = ItemWelcomeMenuBinding.inflate(inflater, binding.items, false)
                    row.name.text = WelcomePlan.translate(i.name, language, fallback)
                    val description = WelcomePlan.translate(i.description, language, fallback)
                    row.description.text = description
                    row.description.visibility = if (description.isEmpty()) View.GONE else View.VISIBLE
                    row.price.text = i.price
                    binding.items.addView(row.root)
                }
                links(tile.links, language, fallback, label("scanWithPhone"))
                photo = tile.imageUrl ?: welcome.photoUrl
            }
        }
        showPhoto(WelcomePlan.absolute(serverUrl, photo))
        if (currentFocus == null) binding.backButton.requestFocus()
        if (!revealed) {
            revealed = true
            revealInOrder(listOf(binding.header, binding.scroll, binding.bottomBar))
        }
    }

    private fun glyphOf(kind: String) = when (kind) {
        "about" -> Glyph.HOTEL
        "hotel_info" -> Glyph.INFO
        "dining" -> Glyph.MENU
        "spa" -> Glyph.SPA
        "nearby" -> Glyph.PLACE
        else -> Glyph.STAR
    }

    private fun header(glyph: Glyph, title: String) {
        binding.icon.setImageDrawable(MenuIcon(glyph, Color.WHITE))
        binding.title.text = title
    }

    private fun body(text: String) {
        binding.body.text = text
        binding.body.visibility = if (text.isBlank()) View.GONE else View.VISIBLE
    }

    /** The page's QR codes: each opens its web address on the guest's phone. */
    private fun links(links: List<DeviceConfig.Welcome.Link>, language: String, fallback: String, hint: String) {
        val size = resources.getDimensionPixelSize(com.hle.launcher.R.dimen.guide_qr_size)
        val inflater = LayoutInflater.from(this)
        for (link in links) {
            val qr = QrCode.bitmap(link.url, size) ?: continue
            val card = ItemGuideLinkBinding.inflate(inflater, binding.links, false)
            card.qr.setImageBitmap(qr)
            val text = WelcomePlan.translate(link.label, language, fallback)
            card.label.text = text
            card.label.visibility = if (text.isBlank()) View.GONE else View.VISIBLE
            card.hint.text = hint
            Luxury.medium(card.label)
            Luxury.light(card.hint)
            card.root.contentDescription = listOf(text, hint).filter { it.isNotBlank() }.joinToString(", ")
            binding.links.addView(card.root)
        }
        binding.links.visibility = if (binding.links.childCount > 0) View.VISIBLE else View.GONE
    }

    private fun softColor() = getColor(com.hle.launcher.R.color.text_soft)

    private fun text(value: String, sizeSp: Float, color: Int, thin: Boolean = false) = TextView(this).apply {
        text = value
        setTextColor(color)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        if (thin) typeface = android.graphics.Typeface.create("sans-serif-thin", android.graphics.Typeface.NORMAL)
        textDirection = View.TEXT_DIRECTION_ANY_RTL
    }

    private fun big(value: String, sizeSp: Float) = binding.items.addView(text(value, sizeSp, Color.WHITE, thin = true))

    private fun line(value: String, sizeSp: Float, color: Int) {
        val v = text(value, sizeSp, color)
        v.setPadding(0, dp(6), 0, 0)
        binding.items.addView(v)
    }

    /** "BREAKFAST" over "07:00 – 10:30", with where it is served. */
    private fun timeRow(name: String, time: String, note: String) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(14), 0, dp(14))
        }
        box.addView(text(name.uppercase(Locale.getDefault()), 15f, getColor(com.hle.launcher.R.color.primary_light)).apply { letterSpacing = 0.15f })
        box.addView(text(time, 44f, Color.WHITE, thin = true))
        if (note.isNotBlank()) box.addView(text(note, 18f, softColor()))
        binding.items.addView(box)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun showPhoto(url: String?) {
        if (url == shownPhoto) return
        shownPhoto = url
        if (url == null) {
            binding.photo.setImageDrawable(null)
            return
        }
        lifecycleScope.launch {
            val file = container.welcomeImages.file(url)
            val metrics = resources.displayMetrics
            val bitmap = file?.let { container.wallpaperLoader.decode(it, metrics.widthPixels, metrics.heightPixels) }
            binding.photo.setImageBitmap(bitmap)
            binding.photo.alpha = 0f
            binding.photo.animate().alpha(1f).setDuration(600L).start()
        }
    }

    private fun callReception(welcome: DeviceConfig.Welcome, language: String) {
        binding.actionButton.isEnabled = false
        lifecycleScope.launch {
            Toast.makeText(this@GuideActivity, requestReceptionCall(this@GuideActivity, welcome, language), Toast.LENGTH_LONG).show()
            delay(10_000L)
            binding.actionButton.isEnabled = true
        }
    }

    companion object {
        const val TILE = "tile"
        const val WEATHER = "weather"
        const val RECEPTION = "reception"
        const val MEALS = "meals"
        private const val EXTRA_SECTION = "section"
        private const val EXTRA_TILE = "tile_id"

        fun tile(context: Context, tileId: String): Intent =
            Intent(context, GuideActivity::class.java).putExtra(EXTRA_SECTION, TILE).putExtra(EXTRA_TILE, tileId)

        fun section(context: Context, section: String): Intent = Intent(context, GuideActivity::class.java).putExtra(EXTRA_SECTION, section)
    }
}
