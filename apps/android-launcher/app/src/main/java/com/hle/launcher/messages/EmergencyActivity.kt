package com.hle.launcher.messages

import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Bundle
import android.util.Log
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityEmergencyBinding
import kotlinx.coroutines.launch

/**
 * An emergency broadcast over the whole screen, with an alarm tone when it first appears. The
 * guest can acknowledge it but not close it: it stays until the hotel ends it or it expires, and
 * comes back whenever the home screen shows.
 */
class EmergencyActivity : AppCompatActivity() {
    private lateinit var binding: ActivityEmergencyBinding
    private val center get() = application.container.messages
    private var tone: ToneGenerator? = null
    private var sounded: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityEmergencyBinding.inflate(layoutInflater)
        setContentView(binding.root)
        sounded = savedInstanceState?.getString(KEY_SOUNDED)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = Unit
        })
        binding.emergencyAcknowledge.setOnClickListener {
            center.inbox.value.emergency?.let { center.markRead(it.id) }
        }
        binding.emergencyAcknowledge.requestFocus()

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                center.inbox.collect { inbox ->
                    val message = inbox.emergency
                    if (message == null) {
                        finish()
                        return@collect
                    }
                    binding.emergencyTitle.text = message.title
                    binding.emergencyBody.text = message.body
                    binding.emergencyNote.setText(if (message.read) R.string.emergency_acknowledged else R.string.emergency_note)
                    if (!message.read && sounded != message.id) {
                        sounded = message.id
                        soundAlarm()
                    }
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        center.emergencyShowing = true
    }

    override fun onStop() {
        center.emergencyShowing = false
        tone?.stopTone()
        super.onStop()
    }

    override fun onDestroy() {
        tone?.release()
        tone = null
        super.onDestroy()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(KEY_SOUNDED, sounded)
    }

    private fun soundAlarm() {
        runCatching {
            val generator = tone ?: ToneGenerator(AudioManager.STREAM_ALARM, ToneGenerator.MAX_VOLUME).also { tone = it }
            generator.startTone(ToneGenerator.TONE_CDMA_EMERGENCY_RINGBACK, ALARM_MS)
        }.onFailure { Log.w(TAG, "Could not sound the alarm tone", it) }
    }

    private companion object {
        const val TAG = "EmergencyActivity"
        const val KEY_SOUNDED = "sounded"
        const val ALARM_MS = 6_000
    }
}
