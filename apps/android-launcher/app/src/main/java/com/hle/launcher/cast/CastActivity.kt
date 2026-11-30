package com.hle.launcher.cast

import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityCastBinding
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.ui.Luxury
import com.hle.launcher.ui.MenuIcon
import com.hle.launcher.ui.QrCode
import com.hle.launcher.ui.goFullScreen
import com.hle.launcher.ui.revealInOrder
import com.hle.launcher.welcome.WelcomePlan
import java.util.Locale
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

/**
 * "Cast to this TV": how guests play videos from their own phone with the TV's built-in Chromecast.
 * Step one joins the hotel Wi-Fi with a QR code (phones find the TV only on the same network), then
 * the guest opens an app and taps its cast button to choose this TV by name. Back returns home.
 */
class CastActivity : AppCompatActivity() {
    private lateinit var binding: ActivityCastBinding
    private val container get() = application.container
    private var revealed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityCastBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()
        binding.castIcon.setImageDrawable(MenuIcon(MenuIcon.Glyph.CAST, ContextCompat.getColor(this, R.color.gold)))
        Luxury.display(binding.headline, binding.step1Number, binding.step2Number, binding.step3Number)
        Luxury.medium(binding.eyebrow, binding.step1Title, binding.step2Title, binding.step3Title)
        Luxury.light(binding.step1Text, binding.step2Text, binding.step3Text)
        Luxury.regular(binding.qrCaption, binding.network)

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                combine(container.guestConfig.config, container.welcomeTrigger.picked) { config, _ -> config }
                    .distinctUntilChanged()
                    .collect { config ->
                        val welcome = config?.welcome
                        // The hotel switched the card off, or the TV left the hotel.
                        if (config == null || welcome == null || !welcome.cast) finish() else render(config, welcome)
                    }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        goFullScreen()
    }

    private fun render(config: DeviceConfig, welcome: DeviceConfig.Welcome) {
        val language = WelcomePlan.language(
            welcome.languages,
            container.welcomeTrigger.languageFor(WelcomePlan.stayKey(config.guest)),
            config.guest?.language,
            Locale.getDefault().toLanguageTag(),
        )
        val label = { key: String -> WelcomePlan.label(welcome, language, key) }
        binding.eyebrow.text = label("castToTv")
        binding.headline.text = label("castHeadline")

        val wifi = CastPlan.wifiStep(welcome)
        val qr = wifi?.takeIf { it.showQr }?.let { QrCode.bitmap(it.qrPayload, resources.getDimensionPixelSize(R.dimen.cast_qr_size)) }
        val steps = mutableListOf<Pair<String, String>>()
        if (wifi != null) {
            steps += label("castStepWifi") to (if (qr != null) label("castStepWifiText") else CastPlan.wifiDetails(wifi, label("network"), label("password")))
        }
        steps += label("castStepApp") to label("castStepAppText")
        steps += label("castStepTap") to "${label("castStepTapText")} ${tvName()}"
        val views = listOf(
            Triple(binding.step1, binding.step1Number, binding.step1Title to binding.step1Text),
            Triple(binding.step2, binding.step2Number, binding.step2Title to binding.step2Text),
            Triple(binding.step3, binding.step3Number, binding.step3Title to binding.step3Text),
        )
        views.forEachIndexed { i, (row, number, texts) ->
            val step = steps.getOrNull(i)
            row.visibility = if (step != null) View.VISIBLE else View.GONE
            if (step != null) {
                number.text = String.format(Locale.getDefault(), "%d", i + 1)
                texts.first.text = step.first
                texts.second.text = step.second
            }
        }

        binding.qr.setImageBitmap(qr)
        binding.qrPanel.visibility = if (qr != null) View.VISIBLE else View.GONE
        binding.qrCaption.text = label("scanWithPhone")
        binding.network.text = wifi?.ssid.orEmpty()
        binding.root.contentDescription = (listOf(label("castToTv"), label("castHeadline")) + steps.flatMap { listOf(it.first, it.second) }).joinToString(". ")
        if (!revealed) {
            revealed = true
            revealInOrder(listOf<View>(binding.headline, binding.step1, binding.step2, binding.step3, binding.qrPanel).filter { it.visibility == View.VISIBLE })
        }
    }

    /** The TV's name as phones list it in their cast menu. */
    private fun tvName(): String =
        CastPlan.tvName(runCatching { Settings.Global.getString(contentResolver, DEVICE_NAME) }.getOrNull(), Build.MODEL)

    private companion object {
        /** Settings.Global.DEVICE_NAME, public from API 25; read by name so older TVs fall back to the model. */
        const val DEVICE_NAME = "device_name"
    }
}

