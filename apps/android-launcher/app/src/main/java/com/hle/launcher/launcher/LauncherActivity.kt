package com.hle.launcher.launcher

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Typeface
import android.os.Bundle
import android.text.format.DateFormat
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.recyclerview.widget.LinearLayoutManager
import com.hle.launcher.R
import com.hle.launcher.branding.ThemeStyle
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityLauncherBinding
import com.hle.launcher.device.DeviceInfo
import com.hle.launcher.enrollment.PairingState
import com.hle.launcher.fleet.FleetService
import com.hle.launcher.fleet.FleetState
import com.hle.launcher.guest.GuestContent
import com.hle.launcher.iptv.PlayerActivity
import com.hle.launcher.messages.Inbox
import com.hle.launcher.messages.MessageActivity
import com.hle.launcher.network.ServerStatus
import com.hle.launcher.settings.ServerSettingsActivity
import com.hle.launcher.welcome.WelcomeActivity
import com.hle.launcher.welcome.WelcomePlan
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** Home screen. Registered as HOME so it replaces the stock TV launcher. */
class LauncherActivity : AppCompatActivity() {
    private lateinit var binding: ActivityLauncherBinding
    private val viewModel: LauncherViewModel by viewModels()
    private val appTiles = AppTileAdapter { tile ->
        if (viewModel.launch(tile.packageName)) application.container.usage.appOpened(tile.packageName, tile.label)
        else Toast.makeText(this, getString(R.string.app_cannot_open, tile.label), Toast.LENGTH_SHORT).show()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityLauncherBinding.inflate(layoutInflater)
        setContentView(binding.root)

        val device = DeviceInfo.current()
        binding.deviceInfo.text = getString(R.string.device_info, device.model, device.androidVersion, device.launcherVersion)
        binding.settingsButton.setOnClickListener {
            startActivity(Intent(this, ServerSettingsActivity::class.java))
        }
        binding.messagesButton.setOnClickListener {
            startActivity(Intent(this, MessageActivity::class.java))
        }
        binding.guideButton.setOnClickListener {
            startActivity(WelcomeActivity.intent(this, powerOn = false))
        }
        binding.watchTvButton.setOnClickListener {
            startActivity(Intent(this, PlayerActivity::class.java))
        }
        binding.appsRow.layoutManager = LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false)
        binding.appsRow.adapter = appTiles
        binding.settingsButton.requestFocus()

        // HOME activity: Back must never leave the launcher.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = Unit
        })

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { viewModel.serverStatus.collect(::render) }
                launch { viewModel.fleetState.collect(::renderFleet) }
                launch { viewModel.pairing.collect(::renderPairing) }
                launch { viewModel.guestContent.collect(::renderGuest) }
                launch { viewModel.style.collect(::applyStyle) }
                launch { viewModel.wallpaper.collect(::showWallpaper) }
                launch { viewModel.hasLiveTv.collect(::renderLiveTv) }
                launch { viewModel.hasWelcome.collect(::renderGuide) }
                launch { viewModel.homeApps.collect(::renderApps) }
                launch { application.container.messages.inbox.collect(::renderMessages) }
                launch {
                    viewModel.logo.collect { bitmap ->
                        binding.logo.setImageBitmap(bitmap)
                        binding.logo.visibility = if (bitmap != null) View.VISIBLE else View.GONE
                        binding.hotelName.visibility = if (bitmap == null && viewModel.guestContent.value != null) View.VISIBLE else View.GONE
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        application.container.signage.homeInteraction()
        application.container.homeVisible.value = true
        showWelcomeAfterPowerOn()
    }

    /** Opens the hotel's welcome screen when the home screen comes up after the TV was switched on. */
    private fun showWelcomeAfterPowerOn() {
        val trigger = application.container.welcomeTrigger
        if (!trigger.consumePowerOn()) return
        lifecycleScope.launch {
            val config = application.container.guestConfig.config.first()
            val stayKey = WelcomePlan.stayKey(config?.guest)
            if (WelcomePlan.shouldShow(config?.welcome, poweredOn = true, stayKey = stayKey, lastShownStay = trigger.lastShownStay)) {
                trigger.shown(stayKey)
                startActivity(WelcomeActivity.intent(this@LauncherActivity, powerOn = true))
            }
        }
    }

    private fun renderGuide(available: Boolean) {
        val wasVisible = binding.guideButton.visibility == View.VISIBLE
        binding.guideButton.visibility = if (available) View.VISIBLE else View.GONE
        if (!available && wasVisible && binding.guideButton.hasFocus()) binding.settingsButton.requestFocus()
    }

    /** Any remote key on the home screen restarts the screensaver's idle time. */
    override fun onUserInteraction() {
        super.onUserInteraction()
        application.container.signage.homeInteraction()
    }

    override fun onPause() {
        application.container.homeVisible.value = false
        super.onPause()
    }

    override fun onStart() {
        super.onStart()
        // Foreground start is always allowed; this also revives the service if the system stopped it.
        FleetService.start(this)
    }

    private var style = ThemeStyle.DEFAULT
    private var hasWallpaper = false

    /** Applies the hotel's theme: colours, font, clock format, layout and what is shown. */
    private fun applyStyle(next: ThemeStyle) {
        style = next
        binding.root.setBackgroundColor(next.backgroundColor)
        updateOverlay()

        val regular = Typeface.create(next.fontFamily, Typeface.NORMAL)
        val emphasis = if (next.lightWeight) regular else Typeface.create(next.fontFamily, Typeface.BOLD)
        listOf(binding.clock, binding.date, binding.guestGreeting, binding.stayInfo, binding.statusText, binding.fleetText, binding.deviceInfo).forEach { it.typeface = regular }
        listOf(binding.hotelName, binding.roomLabel, binding.welcome).forEach { it.typeface = emphasis }
        listOf(binding.clock, binding.hotelName, binding.guestGreeting, binding.welcome, binding.statusText, binding.fleetText).forEach { it.setTextColor(next.textColor) }
        listOf(binding.date, binding.stayInfo, binding.deviceInfo).forEach { it.setTextColor(next.secondaryTextColor) }

        val clockPattern = if (next.use24Hour) "HH:mm" else "h:mm"
        binding.clock.format12Hour = clockPattern
        binding.clock.format24Hour = clockPattern
        binding.clockBlock.visibility = if (next.showClock) View.VISIBLE else View.GONE

        val params = binding.welcomeBlock.layoutParams as FrameLayout.LayoutParams
        params.gravity = if (next.centered) Gravity.CENTER else Gravity.CENTER_VERTICAL or Gravity.START
        binding.welcomeBlock.layoutParams = params
        binding.welcomeBlock.gravity = if (next.centered) Gravity.CENTER_HORIZONTAL else Gravity.START
        val align = if (next.centered) View.TEXT_ALIGNMENT_CENTER else View.TEXT_ALIGNMENT_VIEW_START
        listOf(binding.roomLabel, binding.guestGreeting, binding.welcome, binding.stayInfo).forEach { it.textAlignment = align }

        renderGuest(viewModel.guestContent.value)
    }

    /** Fades the new wallpaper in over the previous one. */
    private fun showWallpaper(bitmap: Bitmap?) {
        hasWallpaper = bitmap != null
        updateOverlay()
        if (bitmap == null) {
            binding.wallpaperFront.setImageDrawable(null)
            binding.wallpaperBack.setImageDrawable(null)
            return
        }
        binding.wallpaperBack.setImageDrawable(binding.wallpaperFront.drawable)
        binding.wallpaperFront.animate().cancel()
        binding.wallpaperFront.alpha = 0f
        binding.wallpaperFront.setImageBitmap(bitmap)
        binding.wallpaperFront.animate().alpha(1f).setDuration(WALLPAPER_FADE_MS).start()
    }

    private fun updateOverlay() {
        binding.wallpaperOverlay.visibility = if (hasWallpaper && style.overlayAlpha > 0) View.VISIBLE else View.GONE
        binding.wallpaperOverlay.alpha = style.overlayAlpha / 255f
    }

    private fun renderGuest(content: GuestContent?) {
        if (!::binding.isInitialized) return
        binding.clock.timeZone = content?.timezone
        binding.date.timeZone = content?.timezone
        if (content == null) {
            binding.welcome.text = getString(R.string.app_name)
            binding.roomLabel.visibility = View.GONE
            binding.stayInfo.visibility = View.GONE
            binding.hotelName.visibility = View.GONE
            binding.guestGreeting.visibility = View.GONE
            showPairingCode()
            return
        }
        binding.welcome.text = content.welcome
        binding.guestGreeting.text = content.guestGreeting
        binding.guestGreeting.visibility = if (content.guestGreeting != null) View.VISIBLE else View.GONE
        binding.hotelName.text = content.hotelName
        binding.hotelName.visibility = if (binding.logo.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        binding.roomLabel.text = content.roomNumber?.let { getString(R.string.room_label, it) }
        binding.roomLabel.visibility = if (content.roomNumber != null && style.showRoomNumber) View.VISIBLE else View.GONE
        val wifi = when {
            !style.showWifi -> null
            content.wifiSsid != null && content.wifiPassword != null -> getString(R.string.stay_wifi, content.wifiSsid, content.wifiPassword)
            content.wifiSsid != null -> getString(R.string.stay_wifi_open, content.wifiSsid)
            else -> null
        }
        val checkout = if (!style.showCheckout) null else {
            formatDeparture(content.departureDate)?.let { getString(R.string.stay_checkout_date, it, content.checkOutTime) }
                ?: getString(R.string.stay_checkout, content.checkOutTime)
        }
        binding.stayInfo.text = listOfNotNull(wifi, checkout).joinToString("    ")
        binding.stayInfo.visibility = if (wifi != null || checkout != null) View.VISIBLE else View.GONE
        val accent = style.accentColor ?: content.accentColor ?: ContextCompat.getColor(this, R.color.primary)
        binding.roomLabel.setTextColor(accent)
        binding.accentBar.setBackgroundColor(accent)
    }

    /** Live TV is the main thing guests do here, so its button takes the focus when it appears. */
    private fun renderLiveTv(available: Boolean) {
        val wasVisible = binding.watchTvButton.visibility == View.VISIBLE
        binding.watchTvButton.visibility = if (available) View.VISIBLE else View.GONE
        if (available && !wasVisible) binding.watchTvButton.requestFocus()
        if (!available && wasVisible && binding.watchTvButton.hasFocus()) binding.settingsButton.requestFocus()
    }

    /** The Messages button shows while the hotel has messages for this TV, with how many are new. */
    private fun renderMessages(inbox: Inbox) {
        val messages = inbox.inbox
        val unread = inbox.unread
        binding.messagesButton.text =
            if (unread > 0) resources.getQuantityString(R.plurals.action_messages_unread, unread, unread) else getString(R.string.action_messages)
        val wasVisible = binding.messagesButton.visibility == View.VISIBLE
        binding.messagesButton.visibility = if (messages.isNotEmpty()) View.VISIBLE else View.GONE
        if (messages.isEmpty() && wasVisible && binding.messagesButton.hasFocus()) binding.settingsButton.requestFocus()
    }

    private fun renderApps(tiles: List<HomeTile>) {
        appTiles.update(tiles)
        binding.appsRow.visibility = if (tiles.isEmpty()) View.GONE else View.VISIBLE
    }

    private companion object {
        const val WALLPAPER_FADE_MS = 1_200L
    }

    /** "4 Dec" in the TV's locale for a YYYY-MM-DD date; null when absent or malformed. */
    private fun formatDeparture(date: String?): String? {
        val parts = date?.split('-')?.mapNotNull { it.toIntOrNull() }?.takeIf { it.size == 3 } ?: return null
        val calendar = Calendar.getInstance().apply { clear(); set(parts[0], parts[1] - 1, parts[2]) }
        val locale = Locale.getDefault()
        return SimpleDateFormat(DateFormat.getBestDateTimePattern(locale, "dMMM"), locale).format(calendar.time)
    }

    private var fleet: FleetState = FleetState.NotEnrolled()
    private var pairing: PairingState = PairingState.Idle

    private fun renderPairing(state: PairingState) {
        pairing = state
        renderFleet(fleet)
        if (viewModel.guestContent.value == null) renderGuest(null)
    }

    /** Until the TV is added, its code fills the home screen so staff can find it in the web admin. */
    private fun showPairingCode() {
        val waiting = pairing as? PairingState.Waiting ?: return
        binding.welcome.text = getString(R.string.pairing_code, waiting.pairingCode)
        binding.guestGreeting.text = getString(R.string.pairing_waiting, waiting.pairingCode)
        binding.guestGreeting.visibility = View.VISIBLE
    }

    private fun renderFleet(state: FleetState) {
        fleet = state
        binding.fleetText.text = when (state) {
            is FleetState.NotEnrolled -> when (val p = pairing) {
                PairingState.Announcing -> getString(R.string.pairing_announcing)
                is PairingState.Waiting -> getString(R.string.pairing_waiting, p.pairingCode)
                is PairingState.Retrying -> getString(R.string.pairing_retrying, p.message)
                PairingState.Idle -> getString(if (state.revoked) R.string.fleet_revoked else R.string.fleet_not_enrolled)
            }
            is FleetState.Connecting -> getString(R.string.fleet_connecting, state.hotelName)
            is FleetState.Connected ->
                if (state.status != null) getString(R.string.fleet_connected_status, state.hotelName, state.status)
                else getString(R.string.fleet_connected, state.hotelName)
            is FleetState.Disconnected -> getString(R.string.fleet_disconnected, state.hotelName, state.reason)
        }
    }

    private fun render(status: ServerStatus) {
        val (text, color) = when (status) {
            ServerStatus.NotConfigured -> getString(R.string.status_not_configured) to R.color.status_unknown
            is ServerStatus.Checking -> getString(R.string.status_checking, status.url) to R.color.status_unknown
            is ServerStatus.Online -> getString(R.string.status_online, status.url) to R.color.status_online
            is ServerStatus.Offline -> getString(R.string.status_offline, status.url) to R.color.status_offline
        }
        binding.statusText.text = text
        binding.statusDot.setColorFilter(ContextCompat.getColor(this, color))
    }
}
