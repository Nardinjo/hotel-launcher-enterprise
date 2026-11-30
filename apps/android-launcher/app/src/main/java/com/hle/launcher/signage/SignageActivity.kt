package com.hle.launcher.signage

import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivitySignageBinding
import com.hle.launcher.network.DeviceConfig
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Plays a signage or screensaver playlist full screen, in a loop. Images show for their seconds and
 * videos play to the end. Any remote key except volume returns to the home screen. Between items it
 * checks the schedule, so it stops when the window ends and picks up playlist changes.
 */
class SignageActivity : AppCompatActivity() {
    private lateinit var binding: ActivitySignageBinding
    private val controller get() = application.container.signage
    private val library get() = application.container.signageLibrary
    private lateinit var placement: String
    private var player: ExoPlayer? = null
    private var schedule: DeviceConfig.MediaSchedule? = null
    private var index = -1
    private var slideJob: Job? = null

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) {
            if (state == Player.STATE_ENDED) next()
        }

        override fun onPlayerError(error: PlaybackException) {
            Log.w(TAG, "Skipping a video that cannot play: ${error.errorCodeName}")
            slideJob?.cancel()
            slideJob = lifecycleScope.launch { delay(MISSING_ITEM_DELAY_MS); next() }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivitySignageBinding.inflate(layoutInflater)
        setContentView(binding.root)
        placement = intent.getStringExtra(EXTRA_PLACEMENT) ?: MediaPlan.SCREENSAVER
    }

    override fun onStart() {
        super.onStart()
        controller.showing.value = true
        player = ExoPlayer.Builder(this).build().also {
            it.addListener(listener)
            // A screensaver in a guest room stays quiet; lobby signage may have sound.
            it.volume = if (placement == MediaPlan.SCREENSAVER) 0f else 1f
            binding.signageVideo.player = it
        }
        index = -1
        next()
    }

    override fun onStop() {
        slideJob?.cancel()
        binding.signageVideo.player = null
        player?.release()
        player = null
        controller.showing.value = false
        super.onStop()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode in PASS_THROUGH_KEYS) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN) {
            controller.leftByGuest(placement)
            finish()
        }
        return true
    }

    private fun next() {
        slideJob?.cancel()
        val current = controller.current(placement)
        if (current == null) {
            finish()
            return
        }
        if (current != schedule) {
            schedule = current
            index = -1
        }
        index = (index + 1) % current.items.size
        val item = current.items[index]
        val file = library.file(item)
        if (file == null || !file.exists()) {
            slideJob = lifecycleScope.launch { delay(MISSING_ITEM_DELAY_MS); next() }
            return
        }
        val slide = MediaPlan.slideMillis(item)
        if (slide == null) {
            binding.signageImage.visibility = View.GONE
            binding.signageVideo.visibility = View.VISIBLE
            player?.apply {
                setMediaItem(MediaItem.fromUri(Uri.fromFile(file)))
                prepare()
                play()
            }
        } else {
            player?.stop()
            slideJob = lifecycleScope.launch {
                // Whole picture, over a soft blur of itself where its shape differs from the screen's.
                val metrics = resources.displayMetrics
                val bitmap = application.container.wallpaperLoader.decode(file, metrics.widthPixels, metrics.heightPixels)
                if (bitmap != null) {
                    binding.signageImage.setImageBitmap(bitmap)
                    binding.signageImage.visibility = View.VISIBLE
                    binding.signageVideo.visibility = View.GONE
                }
                delay(slide)
                next()
            }
        }
    }

    companion object {
        const val EXTRA_PLACEMENT = "placement"
        private const val TAG = "SignageActivity"
        private const val MISSING_ITEM_DELAY_MS = 1_000L
        private val PASS_THROUGH_KEYS = setOf(KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE)
    }
}
