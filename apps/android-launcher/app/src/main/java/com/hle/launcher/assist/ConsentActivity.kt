package com.hle.launcher.assist

import android.os.Bundle
import android.os.SystemClock
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityConsentBinding
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Asks the checked-in guest whether hotel staff may see the screen and use the remote. Declines on
 * its own when nobody answers in time, and closes if staff cancel first. Decline has the focus so
 * a stray OK press never grants access.
 */
class ConsentActivity : AppCompatActivity() {
    private lateinit var binding: ActivityConsentBinding
    private val assist get() = application.container.assist
    private var answered = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityConsentBinding.inflate(layoutInflater)
        setContentView(binding.root)
        val sessionId = intent.getStringExtra(EXTRA_SESSION_ID)
        val session = assist.session.value
        if (sessionId == null || session == null || session.id != sessionId || session.active) {
            finish()
            return
        }
        binding.consentMessage.text = getString(R.string.assist_consent_message, session.staffName)
        binding.consentAllow.setOnClickListener { answer(sessionId, true) }
        binding.consentDecline.setOnClickListener { answer(sessionId, false) }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = answer(sessionId, false)
        })
        binding.consentDecline.requestFocus()

        val deadline = SystemClock.elapsedRealtime() + session.consentSeconds * 1000L
        lifecycleScope.launch {
            while (true) {
                val left = ((deadline - SystemClock.elapsedRealtime() + 999) / 1000).toInt()
                if (left <= 0) {
                    answer(sessionId, false)
                    break
                }
                binding.consentCountdown.text = getString(R.string.assist_consent_countdown, left)
                delay(250)
            }
        }
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.CREATED) {
                // Staff ended the request, or it already has an answer.
                assist.session.collect { if (it == null || it.id != sessionId || it.active) finish() }
            }
        }
    }

    private fun answer(sessionId: String, granted: Boolean) {
        if (answered) return
        answered = true
        assist.answerConsent(sessionId, granted)
        finish()
    }

    companion object {
        const val EXTRA_SESSION_ID = "sessionId"
    }
}
