package com.hle.launcher.welcome

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.animation.DecelerateInterpolator
import android.view.animation.LinearInterpolator
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityOpeningBinding
import com.hle.launcher.ui.Luxury
import com.hle.launcher.ui.goFullScreen
import java.util.Locale
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * The opening screen at power-on: the hotel's logo (or its initials and name in large capitals)
 * for a few seconds, then the welcome screen when it is due, else the home screen. Any key skips it.
 * Set up in the dashboard under Welcome screen > Opening screen.
 */
class OpeningActivity : AppCompatActivity() {
    private lateinit var binding: ActivityOpeningBinding
    private val container get() = application.container
    private var done = false
    private var timer: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityOpeningBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()
        Luxury.display(binding.name, binding.monogram)
        Luxury.regular(binding.tagline)
        binding.content.alpha = 0f
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = next()
        })

        lifecycleScope.launch {
            val config = container.guestConfig.config.first() ?: return@launch next()
            val welcome = config.welcome ?: return@launch next()
            val opening = welcome.opening ?: return@launch next()
            val hotel = config.hotel ?: return@launch next()
            val language = WelcomePlan.language(
                welcome.languages,
                container.welcomeTrigger.languageFor(WelcomePlan.stayKey(config.guest)),
                config.guest?.language,
                Locale.getDefault().toLanguageTag(),
            )
            val tagline = WelcomePlan.translate(opening.tagline, language, welcome.languages.firstOrNull() ?: language)
            binding.tagline.text = tagline
            binding.taglineRow.visibility = if (tagline.isBlank()) View.GONE else View.VISIBLE
            binding.name.text = hotel.name
            binding.monogram.text = OpeningPlan.initials(hotel.name)
            binding.root.contentDescription = listOf(hotel.name, tagline).filter { it.isNotBlank() }.joinToString(", ")

            // The logo, when the hotel has one, stands for the initials and the name.
            val serverUrl = container.credentials.current()?.serverUrl.orEmpty()
            val logo = hotel.logoUrl?.let { if (it.startsWith("http")) it else serverUrl.trimEnd('/') + it }?.let { container.logoLoader.load(it) }
            if (logo != null) {
                binding.logo.setImageBitmap(logo)
                binding.logo.visibility = View.VISIBLE
                binding.monogram.visibility = View.GONE
                binding.name.visibility = View.GONE
            }
            show(OpeningPlan.millis(opening.seconds))
        }
    }

    override fun onResume() {
        super.onResume()
        goFullScreen()
        // The TV switched on with this screen already in front: nothing more to open.
        container.welcomeTrigger.consumePowerOn()
    }

    /** Fades the name in and fills the gold line over [millis], then moves on. */
    private fun show(millis: Long) {
        binding.content.translationY = 16f * resources.displayMetrics.density
        binding.content.animate().alpha(1f).translationY(0f).setDuration(FADE_MS).setInterpolator(DecelerateInterpolator(2f)).start()
        binding.progress.pivotX = 0f
        binding.progress.animate().scaleX(1f).setDuration(millis).setInterpolator(LinearInterpolator()).start()
        timer = lifecycleScope.launch {
            delay(millis)
            next()
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode in VOLUME_KEYS) return super.onKeyDown(keyCode, event)
        next()
        return true
    }

    /** On to the welcome screen (if it is due) or back to the home screen. */
    private fun next() {
        if (done) return
        done = true
        timer?.cancel()
        if (intent.getBooleanExtra(EXTRA_THEN_WELCOME, false)) startActivity(WelcomeActivity.intent(this, powerOn = true))
        finish()
        @Suppress("DEPRECATION")
        overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out)
    }

    companion object {
        private const val EXTRA_THEN_WELCOME = "then_welcome"
        private const val FADE_MS = 900L
        private val VOLUME_KEYS = setOf(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE)

        fun intent(context: Context, thenWelcome: Boolean): Intent =
            Intent(context, OpeningActivity::class.java).putExtra(EXTRA_THEN_WELCOME, thenWelcome)
    }
}
