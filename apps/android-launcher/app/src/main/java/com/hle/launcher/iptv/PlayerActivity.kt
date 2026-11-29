package com.hle.launcher.iptv

import android.content.Context
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.format.DateFormat
import android.view.KeyEvent
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.recyclerview.widget.LinearLayoutManager
import com.hle.launcher.BuildConfig
import com.hle.launcher.R
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityPlayerBinding
import com.hle.launcher.network.ChannelList
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Full-screen live TV. Channel up/down (or the arrow keys) zap, digits tune by number, OK opens the
 * channel list, Info shows what is on. The last channel watched is remembered.
 */
@OptIn(UnstableApi::class)
class PlayerActivity : AppCompatActivity() {
    private lateinit var binding: ActivityPlayerBinding
    private lateinit var player: ExoPlayer
    private lateinit var adapter: ChannelListAdapter
    private val container by lazy { application.container }
    private val handler = Handler(Looper.getMainLooper())
    private var navigator = ChannelNavigator(emptyList())
    private var guide = GuideIndex(null)
    private val entry = NumberEntry()
    private var tunedUrl: String? = null
    private var multicastLock: WifiManager.MulticastLock? = null

    private val hideBanner = Runnable { binding.banner.visibility = View.GONE }
    private val commitNumber = Runnable { commitEntry() }
    private val hideMessage = Runnable { binding.message.visibility = View.GONE }
    private val retry = Runnable { if (tunedUrl != null) player.prepare() }

    private val listener = object : Player.Listener {
        override fun onPlayerError(error: PlaybackException) {
            if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                player.seekToDefaultPosition()
                player.prepare()
                return
            }
            container.usage.viewing.stopped()
            val name = navigator.current?.name ?: return
            showMessage(getString(R.string.tv_unavailable, name), autoHide = false)
            handler.removeCallbacks(retry)
            handler.postDelayed(retry, RETRY_MS)
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_READY) {
                handler.removeCallbacks(retry)
                binding.message.visibility = View.GONE
                // Viewing counts from the moment the picture is up, not from when the guest tuned.
                navigator.current?.let { container.usage.viewing.playing(it.id, it.name) }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityPlayerBinding.inflate(layoutInflater)
        setContentView(binding.root)

        player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(IptvDataSource.Factory(this, "HotelLauncher/${BuildConfig.VERSION_NAME}")))
            .build()
        player.addListener(listener)
        binding.playerView.player = player

        adapter = ChannelListAdapter { channel ->
            hideList()
            tune(navigator.select(channel))
        }
        binding.channelList.layoutManager = LinearLayoutManager(this)
        binding.channelList.adapter = adapter

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    binding.channelPanel.visibility == View.VISIBLE -> hideList()
                    entry.digits.isNotEmpty() -> clearEntry()
                    else -> finish()
                }
            }
        })

        showMessage(getString(R.string.tv_loading), autoHide = false)
        lifecycleScope.launch {
            container.iptv.loadGuide()
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { container.iptv.channels.collect(::onChannels) }
                launch {
                    container.iptv.guide.collect {
                        guide = GuideIndex(it)
                        renderBanner()
                        refreshList()
                    }
                }
                launch {
                    // Keep the banner's progress current and top up the guide before it runs out.
                    while (true) {
                        delay(TICK_MS)
                        if (binding.banner.visibility == View.VISIBLE) renderBanner()
                        val endsAt = guide.endsAt
                        if (endsAt == null || endsAt - System.currentTimeMillis() < GUIDE_TOP_UP_MS) {
                            container.iptv.sync(container.guestConfig.config.first()?.iptv, forceGuide = true)
                        }
                    }
                }
            }
        }
    }

    override fun onStop() {
        super.onStop()
        // Free the decoder and the multicast subscription while the guest is elsewhere. Coming back,
        // the channel list is collected again and retunes the current channel.
        handler.removeCallbacksAndMessages(null)
        container.usage.viewing.stopped()
        player.stop()
        tunedUrl = null
        releaseMulticast()
    }

    override fun onDestroy() {
        super.onDestroy()
        player.removeListener(listener)
        player.release()
    }

    private suspend fun onChannels(list: ChannelList?) {
        val channels = list?.channels.orEmpty()
        if (channels.isEmpty()) {
            navigator = ChannelNavigator(emptyList())
            player.stop()
            tunedUrl = null
            showMessage(getString(R.string.tv_no_channels), autoHide = false)
            refreshList()
            return
        }
        val keep = navigator.current?.id ?: container.iptv.lastChannelId()
        navigator = ChannelNavigator(channels)
        val channel = navigator.start(keep) ?: return
        refreshList()
        // A lineup update that leaves this channel's stream as it was does not interrupt it.
        if (channel.streamUrl != tunedUrl) tune(channel) else renderBanner()
    }

    private fun tune(channel: LiveChannel) {
        // A new picture starts a new session once it is up.
        container.usage.viewing.stopped()
        handler.removeCallbacks(retry)
        binding.message.visibility = View.GONE
        tunedUrl = channel.streamUrl
        val uri = Uri.parse(channel.streamUrl)
        val item = MediaItem.Builder().setUri(uri).apply { mimeTypeFor(channel.streamUrl)?.let(::setMimeType) }.build()
        if (isMulticast(uri)) acquireMulticast() else releaseMulticast()
        player.setMediaItem(item)
        player.prepare()
        player.playWhenReady = true
        lifecycleScope.launch { container.iptv.rememberChannel(channel.id) }
        refreshList()
        showBanner()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (binding.channelPanel.visibility == View.VISIBLE) {
            if (keyCode == KeyEvent.KEYCODE_CHANNEL_UP || keyCode == KeyEvent.KEYCODE_CHANNEL_DOWN) hideList() else return super.onKeyDown(keyCode, event)
        }
        val digit = digitOf(keyCode)
        when {
            digit != null -> typeDigit(digit)
            keyCode == KeyEvent.KEYCODE_CHANNEL_UP || keyCode == KeyEvent.KEYCODE_DPAD_UP -> navigator.up()?.let(::tune)
            keyCode == KeyEvent.KEYCODE_CHANNEL_DOWN || keyCode == KeyEvent.KEYCODE_DPAD_DOWN -> navigator.down()?.let(::tune)
            keyCode == KeyEvent.KEYCODE_LAST_CHANNEL -> navigator.last()?.let(::tune)
            keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER ->
                if (entry.digits.isNotEmpty()) commitEntry() else showList()
            keyCode == KeyEvent.KEYCODE_GUIDE || keyCode == KeyEvent.KEYCODE_MENU -> showList()
            keyCode == KeyEvent.KEYCODE_INFO || keyCode == KeyEvent.KEYCODE_DPAD_LEFT || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT -> showBanner()
            else -> return super.onKeyDown(keyCode, event)
        }
        return true
    }

    private fun typeDigit(digit: Int) {
        if (navigator.channels.isEmpty()) return
        val complete = entry.type(digit)
        if (entry.digits.isEmpty()) return
        binding.numberEntry.text = entry.digits
        binding.numberEntry.visibility = View.VISIBLE
        handler.removeCallbacks(commitNumber)
        if (complete) commitEntry() else handler.postDelayed(commitNumber, NUMBER_COMMIT_MS)
    }

    private fun commitEntry() {
        handler.removeCallbacks(commitNumber)
        binding.numberEntry.visibility = View.GONE
        val number = entry.commit() ?: return
        val channel = navigator.byNumber(number)
        if (channel == null) showMessage(getString(R.string.tv_no_such_channel, number), autoHide = true) else tune(channel)
    }

    private fun clearEntry() {
        handler.removeCallbacks(commitNumber)
        entry.clear()
        binding.numberEntry.visibility = View.GONE
    }

    private fun showBanner() {
        renderBanner()
        if (navigator.current == null) return
        binding.banner.visibility = View.VISIBLE
        handler.removeCallbacks(hideBanner)
        handler.postDelayed(hideBanner, BANNER_MS)
    }

    private fun renderBanner() {
        val channel = navigator.current ?: return
        val now = System.currentTimeMillis()
        binding.channelNumber.text = String.format(Locale.getDefault(), "%d", channel.number)
        binding.channelName.text = channel.name
        val airing = guide.now(channel.id, now)
        val next = guide.next(channel.id, now)
        binding.nowTitle.text = airing?.title ?: getString(R.string.tv_no_guide)
        binding.nowTimes.visibility = if (airing != null) View.VISIBLE else View.GONE
        binding.nowDescription.visibility = if (!airing?.description.isNullOrBlank()) View.VISIBLE else View.GONE
        if (airing != null) {
            binding.nowRange.text = getString(R.string.tv_time_range, time(airing.startMillis), time(airing.endMillis))
            binding.nowProgress.progress = (airing.progress(now) * 1000).toInt()
            binding.nowDescription.text = airing.description
        }
        binding.nextTitle.text = next?.let { getString(R.string.tv_next, time(it.startMillis), it.title) }
        binding.nextTitle.visibility = if (next != null) View.VISIBLE else View.GONE
    }

    private fun showList() {
        if (navigator.channels.isEmpty()) return
        binding.banner.visibility = View.GONE
        refreshList()
        binding.channelPanel.visibility = View.VISIBLE
        val position = adapter.positionOf(navigator.current?.id)
        binding.channelList.scrollToPosition(position)
        binding.channelList.post { binding.channelList.findViewHolderForAdapterPosition(position)?.itemView?.requestFocus() }
    }

    private fun hideList() {
        binding.channelPanel.visibility = View.GONE
        binding.playerView.requestFocus()
    }

    private fun refreshList() {
        val now = System.currentTimeMillis()
        adapter.update(navigator.channels, navigator.current?.id) { id -> guide.now(id, now)?.title }
    }

    private fun showMessage(text: String, autoHide: Boolean) {
        binding.message.text = text
        binding.message.visibility = View.VISIBLE
        handler.removeCallbacks(hideMessage)
        if (autoHide) handler.postDelayed(hideMessage, BANNER_MS)
    }

    private fun time(millis: Long): String = DateFormat.getTimeFormat(this).format(Date(millis))

    /** Multicast on Wi-Fi only arrives while the app holds a multicast lock. */
    private fun acquireMulticast() {
        if (multicastLock?.isHeld == true) return
        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
        multicastLock = wifi.createMulticastLock("hle-live-tv").apply {
            setReferenceCounted(false)
            acquire()
        }
    }

    private fun releaseMulticast() {
        multicastLock?.takeIf { it.isHeld }?.release()
        multicastLock = null
    }

    private companion object {
        const val BANNER_MS = 5_000L
        const val NUMBER_COMMIT_MS = 2_000L
        const val RETRY_MS = 10_000L
        const val TICK_MS = 60_000L
        const val GUIDE_TOP_UP_MS = 2 * 60 * 60 * 1000L

        fun digitOf(keyCode: Int): Int? = when (keyCode) {
            in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> keyCode - KeyEvent.KEYCODE_0
            in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 -> keyCode - KeyEvent.KEYCODE_NUMPAD_0
            else -> null
        }

        fun isMulticast(uri: Uri): Boolean {
            val scheme = uri.scheme?.lowercase(Locale.ROOT)
            return scheme == "udp" || scheme == "rtp"
        }

        /** HLS and DASH streams whose address does not end in .m3u8 or .mpd still need the right parser. */
        fun mimeTypeFor(url: String): String? {
            val path = url.lowercase(Locale.ROOT)
            return when {
                path.contains(".m3u8") -> MimeTypes.APPLICATION_M3U8
                path.contains(".mpd") -> MimeTypes.APPLICATION_MPD
                else -> null
            }
        }
    }
}
