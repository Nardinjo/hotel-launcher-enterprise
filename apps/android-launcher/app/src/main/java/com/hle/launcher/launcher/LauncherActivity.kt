package com.hle.launcher.launcher

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Typeface
import android.os.Bundle
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.widget.ImageView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.viewModels
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.recyclerview.widget.LinearLayoutManager
import com.hle.launcher.R
import com.hle.launcher.alarm.AlarmSetActivity
import com.hle.launcher.branding.ThemeStyle
import com.hle.launcher.cast.CastActivity
import com.hle.launcher.container
import com.hle.launcher.databinding.ActivityLauncherBinding
import com.hle.launcher.device.DeviceInfo
import com.hle.launcher.enrollment.PairingState
import com.hle.launcher.fleet.FleetService
import com.hle.launcher.fleet.FleetState
import com.hle.launcher.guest.GuestContent
import com.hle.launcher.guest.TimeGreeting
import com.hle.launcher.guide.GuideActivity
import com.hle.launcher.home.MenuCardAdapter
import com.hle.launcher.home.MenuEntry
import com.hle.launcher.home.MenuTextAdapter
import com.hle.launcher.home.SecretKeys
import com.hle.launcher.iptv.PlayerActivity
import com.hle.launcher.messages.MessageActivity
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.ServerStatus
import com.hle.launcher.network.WeatherReport
import com.hle.launcher.settings.ServerSettingsActivity
import com.hle.launcher.signage.MediaPlan
import com.hle.launcher.streaming.StreamingActivity
import com.hle.launcher.ui.Luxury
import com.hle.launcher.ui.goFullScreen
import com.hle.launcher.ui.revealInOrder
import com.hle.launcher.welcome.OpeningActivity
import com.hle.launcher.welcome.WelcomeActivity
import com.hle.launcher.welcome.WelcomePlan
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Home screen. Registered as HOME so it replaces the stock TV launcher. The hotel photo fills the
 * screen, with a greeting, the clock and weather, and the guest menu along the bottom. The server
 * address and settings show only until the TV has connected for the first time; after that staff
 * reach them with a hidden key sequence (SecretKeys).
 */
class LauncherActivity : AppCompatActivity() {
    private lateinit var binding: ActivityLauncherBinding
    private val viewModel: LauncherViewModel by viewModels()
    private val prefs by lazy { getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
    private val secretKeys = SecretKeys()
    private val appTiles = AppTileAdapter { tile ->
        if (viewModel.launch(tile.packageName)) application.container.usage.appOpened(tile.packageName, tile.label)
        else Toast.makeText(this, getString(R.string.app_cannot_open, tile.label), Toast.LENGTH_SHORT).show()
    }
    private val menuCards = MenuCardAdapter(::open, ::loadCardPhoto, ::onCardFocus)
    /** The same menu as a list of names, for the "full photo" layout. */
    private val menuNames = MenuTextAdapter(::open, ::onCardFocus)
    private var serverUrl: String = ""
    private var revealed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityLauncherBinding.inflate(layoutInflater)
        setContentView(binding.root)
        goFullScreen()

        val device = DeviceInfo.current()
        binding.deviceInfo.text = getString(R.string.device_info, device.model, device.androidVersion, device.launcherVersion)
        binding.settingsButton.setOnClickListener { startActivity(Intent(this, ServerSettingsActivity::class.java)) }
        binding.menuRow.layoutManager = LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false)
        binding.menuRow.adapter = menuCards
        binding.menuRow.itemAnimator = null
        binding.menuList.layoutManager = LinearLayoutManager(this)
        binding.menuList.adapter = menuNames
        binding.menuList.itemAnimator = null
        binding.appsRow.layoutManager = LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false)
        binding.appsRow.adapter = appTiles
        Luxury.display(binding.hotelName, binding.clock, binding.guestGreeting)
        Luxury.light(binding.welcome, binding.weatherChip)
        Luxury.regular(binding.date, binding.stayInfo, binding.offerTitle)
        Luxury.medium(binding.roomLabel, binding.offerLabel, binding.sideGreeting)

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
                launch { viewModel.wallpaper.collect(::showBaseWallpaper) }
                launch {
                    // Time of day: the greeting and the night dimming follow the hotel's clock.
                    while (true) {
                        renderGuest(viewModel.guestContent.value)
                        renderNight()
                        delay(MINUTE_MS)
                    }
                }
                launch { viewModel.homeApps.collect(::renderApps) }
                launch { viewModel.menu.collect(::renderMenu) }
                launch { application.container.credentials.credentials.collect { serverUrl = it?.serverUrl.orEmpty() } }
                launch {
                    combine(viewModel.welcome, application.container.weather.report, viewModel.language) { w, r, l -> Triple(w, r, l) }
                        .collect { (w, r, l) -> renderTopInfo(w, r, l) }
                }
                launch {
                    viewModel.logo.collect { bitmap ->
                        binding.logo.setImageBitmap(bitmap)
                        binding.logo.visibility = if (bitmap != null) View.VISIBLE else View.GONE
                        binding.hotelName.visibility = if (bitmap == null && viewModel.guestContent.value != null) View.VISIBLE else View.GONE
                    }
                }
            }
        }
        renderSetupBar()
    }

    override fun onResume() {
        super.onResume()
        goFullScreen()
        application.container.signage.homeInteraction()
        application.container.homeVisible.value = true
        viewModel.refreshInstalledApps()
        showWelcomeAfterPowerOn()
    }

    /** Opens the hotel's welcome screen when the home screen comes up after the TV was switched on. */
    private fun showWelcomeAfterPowerOn() {
        val trigger = application.container.welcomeTrigger
        if (!trigger.consumePowerOn()) return
        lifecycleScope.launch {
            val config = application.container.guestConfig.config.first()
            val stayKey = WelcomePlan.stayKey(config?.guest)
            val welcome = WelcomePlan.shouldShow(config?.welcome, poweredOn = true, stayKey = stayKey, lastShownStay = trigger.lastShownStay)
            if (welcome) trigger.shown(stayKey)
            when {
                // The hotel's name first, then the welcome screen (if it is due).
                config?.welcome?.opening != null -> startActivity(OpeningActivity.intent(this@LauncherActivity, thenWelcome = welcome))
                welcome -> startActivity(WelcomeActivity.intent(this@LauncherActivity, powerOn = true))
            }
        }
    }

    /** Any remote key on the home screen restarts the screensaver's idle time. */
    override fun onUserInteraction() {
        super.onUserInteraction()
        application.container.signage.homeInteraction()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && secretKeys.onKey(event.keyCode, SystemClock.uptimeMillis())) {
            showStaffPanel()
            return true
        }
        return super.dispatchKeyEvent(event)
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

    // ---- Guest menu ----

    /** The menu guests use with this theme: the row of cards, or the list of names on the left. */
    private val activeMenu get() = if (style.fullPhoto) binding.menuList else binding.menuRow

    private fun renderMenu(entries: List<MenuEntry>) {
        menuEntries = entries
        menuNames.submitList(entries)
        val hadFocus = activeMenu.hasFocus()
        menuCards.submitList(entries) {
            showMenus()
            if (entries.isNotEmpty() && !hadFocus && currentFocus == null) activeMenu.post { activeMenu.getChildAt(0)?.requestFocus() }
            if (entries.isNotEmpty() && !revealed) {
                revealed = true
                revealInOrder(listOf(binding.welcomeBlock, binding.sideMenu, binding.menuRow, binding.appsRow))
            }
        }
    }

    private var menuEntries: List<MenuEntry> = emptyList()

    /** Shows the menu of the theme's layout and hides the other one. */
    private fun showMenus() {
        val any = menuEntries.isNotEmpty()
        binding.menuRow.visibility = if (any && !style.fullPhoto) View.VISIBLE else View.GONE
        binding.sideMenu.visibility = if (any && style.fullPhoto) View.VISIBLE else View.GONE
        // The greeting moves to the top of the list; today's offer keeps its place on the right.
        binding.welcomeBlock.visibility = if (style.fullPhoto) View.INVISIBLE else View.VISIBLE
    }

    private fun open(entry: MenuEntry) {
        when (val action = entry.action) {
            MenuEntry.Action.WatchTv -> startActivity(Intent(this, PlayerActivity::class.java))
            MenuEntry.Action.Streaming -> startActivity(Intent(this, StreamingActivity::class.java))
            is MenuEntry.Action.Tile -> startActivity(GuideActivity.tile(this, action.tileId))
            MenuEntry.Action.Weather -> startActivity(GuideActivity.section(this, GuideActivity.WEATHER))
            MenuEntry.Action.Reception -> startActivity(GuideActivity.section(this, GuideActivity.RECEPTION))
            MenuEntry.Action.Meals -> startActivity(GuideActivity.section(this, GuideActivity.MEALS))
            MenuEntry.Action.Alarm -> startActivity(Intent(this, AlarmSetActivity::class.java))
            MenuEntry.Action.Messages -> startActivity(Intent(this, MessageActivity::class.java))
            MenuEntry.Action.Cast -> startActivity(Intent(this, CastActivity::class.java))
        }
    }

    private fun loadCardPhoto(view: ImageView, path: String?, large: Boolean) {
        val url = WelcomePlan.absolute(serverUrl, path)
        view.tag = url
        if (url == null) {
            view.setImageDrawable(null)
            view.visibility = View.GONE
            return
        }
        lifecycleScope.launch {
            val file = application.container.welcomeImages.file(url)
            val (width, height) = if (large) tilePhotoWidth to tilePhotoHeight else cardPhotoWidth to cardPhotoHeight
            val bitmap = file?.let { application.container.wallpaperLoader.decode(it, width, height) }
            // The view may have been reused for another card meanwhile.
            if (view.tag != url) return@launch
            view.setImageBitmap(bitmap)
            view.visibility = if (bitmap != null) View.VISIBLE else View.GONE
        }
    }

    /** Cards are composed at their own shape, so their photo shows whole too. */
    private val cardPhotoWidth by lazy { (CARD_WIDTH_DP * resources.displayMetrics.density).toInt() }
    private val cardPhotoHeight by lazy { (CARD_HEIGHT_DP * resources.displayMetrics.density).toInt() }
    private val tilePhotoWidth by lazy { (TILE_WIDTH_DP * resources.displayMetrics.density).toInt() }
    private val tilePhotoHeight by lazy { (TILE_HEIGHT_DP * resources.displayMetrics.density).toInt() }

    // ---- The photo follows the focus ----

    private var baseWallpaper: Bitmap? = null
    private var focusPhotoUrl: String? = null
    private var focusPhotoJob: Job? = null

    /**
     * While a card with its own photo has the focus, that photo fills the screen behind the menu,
     * after a short pause so scrolling past cards stays calm. Other cards bring the hotel photo back.
     */
    private fun onCardFocus(entry: MenuEntry, focused: Boolean) {
        // Photo tiles already show their photo large; the hotel photo stays behind them.
        val url = if (focused && !style.photoTiles) WelcomePlan.absolute(serverUrl, entry.imageUrl) else null
        focusPhotoJob?.cancel()
        focusPhotoJob = lifecycleScope.launch {
            delay(if (focused) FOCUS_PHOTO_DELAY_MS else FOCUS_RETURN_DELAY_MS)
            if (url == focusPhotoUrl) return@launch
            if (url == null) {
                focusPhotoUrl = null
                crossfade(baseWallpaper)
                return@launch
            }
            val metrics = resources.displayMetrics
            val bitmap = application.container.welcomeImages.file(url)?.let { application.container.wallpaperLoader.decode(it, metrics.widthPixels, metrics.heightPixels) }
                ?: return@launch
            focusPhotoUrl = url
            crossfade(bitmap)
        }
    }

    /** Weather in the top bar, and today's offer under the greeting. */
    private fun renderTopInfo(welcome: DeviceConfig.Welcome?, report: WeatherReport?, language: String) {
        if (welcome?.weather != null && report != null) {
            val unit = if (report.unit == "fahrenheit") "°F" else "°"
            binding.weatherChip.text = "${WelcomePlan.weatherSymbol(report.condition)}  ${report.temperature}$unit"
            binding.weatherChip.contentDescription = WelcomePlan.label(welcome, language, "weather_${report.condition}")
            binding.weatherChip.visibility = View.VISIBLE
        } else {
            binding.weatherChip.visibility = View.GONE
        }
        val offer = welcome?.let { w ->
            val zone = viewModel.guestContent.value?.timezone ?: java.util.TimeZone.getDefault().id
            WelcomePlan.promotionsForDay(w.promotions, MediaPlan.clock(zone, System.currentTimeMillis())).firstOrNull()
        }
        if (welcome != null && offer != null) {
            val fallback = welcome.languages.firstOrNull() ?: language
            binding.offerLabel.text = WelcomePlan.label(welcome, language, "todaysOffers")
            binding.offerTitle.text = WelcomePlan.translate(offer.title, language, fallback) + (WelcomePlan.hours(offer.startTime, offer.endTime)?.let { "  ·  $it" } ?: "")
            binding.offerCard.visibility = View.VISIBLE
        } else {
            binding.offerCard.visibility = View.GONE
        }
    }

    // ---- Theme and photo ----

    private var style = ThemeStyle.DEFAULT
    private var hasWallpaper = false

    /** Applies the hotel's theme: colours, font, clock format and what is shown. */
    private fun applyStyle(next: ThemeStyle) {
        style = next
        binding.root.setBackgroundColor(next.backgroundColor)
        updateOverlay()
        // The bundled fonts are the default look; a hotel that picked another font in its theme gets it.
        val regular = if (next.fontFamily == "sans-serif") Luxury.regular(this) else Typeface.create(next.fontFamily, Typeface.NORMAL)
        listOf(binding.date, binding.stayInfo, binding.statusText, binding.fleetText, binding.deviceInfo).forEach { it.typeface = regular }
        val clockPattern = if (next.use24Hour) "HH:mm" else "h:mm"
        binding.clock.format12Hour = clockPattern
        binding.clock.format24Hour = clockPattern
        binding.clockBlock.visibility = if (next.showClock) View.VISIBLE else View.GONE
        applyMenuLayout(next)
        renderGuest(viewModel.guestContent.value)
    }

    /** Small bronze cards, the large photo tiles of the "photo tiles" layout, or the names of "full photo". */
    private var fullPhotoShown = false

    private fun applyMenuLayout(next: ThemeStyle) {
        if (fullPhotoShown != next.fullPhoto) {
            val hadFocus = binding.menuRow.hasFocus() || binding.menuList.hasFocus()
            fullPhotoShown = next.fullPhoto
            showMenus()
            if (hadFocus) activeMenu.post { activeMenu.getChildAt(0)?.requestFocus() }
        }
        val photoTiles = next.photoTiles
        if (menuCards.photoTiles == photoTiles && binding.menuRow.layoutParams.height > 0) return
        val density = resources.displayMetrics.density
        binding.menuRow.layoutParams = binding.menuRow.layoutParams.apply {
            height = ((if (photoTiles) TILE_ROW_HEIGHT_DP else CARD_ROW_HEIGHT_DP) * density).toInt()
        }
        val vertical = ((if (photoTiles) TILE_ROW_PADDING_DP else CARD_ROW_PADDING_DP) * density).toInt()
        binding.menuRow.setPadding(binding.menuRow.paddingLeft, vertical, binding.menuRow.paddingRight, vertical)
        // Room for the tall tiles: the welcome message keeps to one line.
        binding.welcome.maxLines = if (photoTiles) 1 else 2
        val hadFocus = binding.menuRow.hasFocus()
        menuCards.photoTiles = photoTiles
        if (photoTiles) focusPhotoUrl?.let { focusPhotoUrl = null; crossfade(baseWallpaper) }
        if (hadFocus) binding.menuRow.post { binding.menuRow.getChildAt(0)?.requestFocus() }
    }

    /** The theme's photo (or slideshow). Waits while a card's own photo is showing. */
    private fun showBaseWallpaper(bitmap: Bitmap?) {
        baseWallpaper = bitmap
        if (focusPhotoUrl == null) crossfade(bitmap)
    }

    /** Fades the new photo in over the previous one. */
    private fun crossfade(bitmap: Bitmap?) {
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

    /** Night comfort: from 23:00 to 06:00 hotel time the photo dims a little, gently. */
    private fun renderNight() {
        val zone = viewModel.guestContent.value?.timezone ?: java.util.TimeZone.getDefault().id
        val minute = MediaPlan.clock(zone, System.currentTimeMillis()).minute
        val night = minute >= NIGHT_FROM_MIN || minute < NIGHT_UNTIL_MIN
        val target = if (night) NIGHT_SHADE else 0f
        if (binding.nightShade.alpha != target) binding.nightShade.animate().alpha(target).setDuration(NIGHT_FADE_MS).start()
    }

    private fun updateOverlay() {
        binding.wallpaperOverlay.visibility = if (hasWallpaper && style.overlayAlpha > 0) View.VISIBLE else View.GONE
        binding.wallpaperOverlay.alpha = style.overlayAlpha / 255f
    }

    // ---- Greeting ----

    private fun renderGuest(content: GuestContent?) {
        if (!::binding.isInitialized) return
        binding.clock.timeZone = content?.timezone
        binding.date.timeZone = content?.timezone
        if (content == null) {
            binding.welcome.text = getString(R.string.app_name)
            binding.roomLabel.visibility = View.GONE
            binding.goldRule.visibility = View.GONE
            binding.stayInfo.visibility = View.GONE
            binding.hotelName.visibility = View.GONE
            binding.guestGreeting.visibility = View.GONE
            showPairingCode()
            return
        }
        binding.welcome.text = content.welcome
        binding.guestGreeting.text = content.guestGreeting ?: content.hotelName
        binding.guestGreeting.visibility = View.VISIBLE
        binding.hotelName.text = content.hotelName
        binding.hotelName.visibility = if (binding.logo.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        // "Good evening · Room 204", then "Check-out tomorrow, 11:00" on the last days of the stay.
        val now = MediaPlan.clock(content.timezone, System.currentTimeMillis())
        val room = content.roomNumber?.takeIf { style.showRoomNumber }?.let { getString(R.string.room_label, it) }
        binding.roomLabel.text = listOfNotNull(TimeGreeting.format(content.language, now.minute), room).joinToString("  ·  ")
        binding.roomLabel.visibility = View.VISIBLE
        binding.goldRule.visibility = View.VISIBLE
        binding.sideGreeting.text = binding.roomLabel.text
        val stayNote = if (style.showCheckout) TimeGreeting.checkOut(content.language, now.date, content.departureDate, content.checkOutTime) else null
        binding.stayInfo.text = stayNote
        binding.stayInfo.visibility = if (stayNote != null) View.VISIBLE else View.GONE
    }

    private fun renderApps(tiles: List<HomeTile>) {
        appTiles.update(tiles)
        binding.appsRow.visibility = if (tiles.isEmpty()) View.GONE else View.VISIBLE
    }

    // ---- Setup status, hidden from guests once connected ----

    private var fleet: FleetState = FleetState.NotEnrolled()
    private var pairing: PairingState = PairingState.Idle
    private var status: ServerStatus = ServerStatus.NotConfigured

    /** True once the TV has connected to the hotel: from then on guests never see the server details. */
    private val setUp: Boolean get() = prefs.getBoolean(KEY_CONNECTED_ONCE, false)

    private fun renderSetupBar() {
        // A TV that left the hotel (or was removed) shows its details again until it is added back.
        val show = !setUp || fleet is FleetState.NotEnrolled
        binding.statusBar.visibility = if (show) View.VISIBLE else View.GONE
        if (!show && binding.settingsButton.hasFocus()) activeMenu.getChildAt(0)?.requestFocus()
        if (show && currentFocus == null) binding.settingsButton.requestFocus()
    }

    private fun renderPairing(state: PairingState) {
        pairing = state
        renderFleet(fleet)
        if (viewModel.guestContent.value == null) renderGuest(null)
    }

    /** Until the TV is added, its code fills the home screen so staff can find it in the web admin. */
    private fun showPairingCode() {
        val waiting = pairing as? PairingState.Waiting ?: return
        binding.welcome.text = getString(R.string.pairing_waiting, waiting.pairingCode)
        binding.guestGreeting.text = getString(R.string.pairing_code, waiting.pairingCode)
        binding.guestGreeting.visibility = View.VISIBLE
    }

    private fun fleetLine(state: FleetState): String = when (state) {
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

    private fun renderFleet(state: FleetState) {
        fleet = state
        if (state is FleetState.Connected && !setUp) prefs.edit().putBoolean(KEY_CONNECTED_ONCE, true).apply()
        binding.fleetText.text = fleetLine(state)
        renderSetupBar()
    }

    private fun statusLine(s: ServerStatus): String = when (s) {
        ServerStatus.NotConfigured -> getString(R.string.status_not_configured)
        is ServerStatus.Checking -> getString(R.string.status_checking, s.url)
        is ServerStatus.Online -> getString(R.string.status_online, s.url)
        is ServerStatus.Offline -> getString(R.string.status_offline, s.url)
    }

    private fun render(s: ServerStatus) {
        status = s
        val color = when (s) {
            ServerStatus.NotConfigured, is ServerStatus.Checking -> R.color.status_unknown
            is ServerStatus.Online -> R.color.status_online
            is ServerStatus.Offline -> R.color.status_offline
        }
        binding.statusText.text = statusLine(s)
        binding.statusDot.setColorFilter(ContextCompat.getColor(this, color))
    }

    /** For hotel staff: the connection details and the way to the server settings. */
    private fun showStaffPanel() {
        val device = DeviceInfo.current()
        AlertDialog.Builder(this)
            .setTitle(R.string.staff_panel_title)
            .setMessage(listOf(statusLine(status), fleetLine(fleet), getString(R.string.device_info, device.model, device.androidVersion, device.launcherVersion)).joinToString("\n\n"))
            .setPositiveButton(R.string.action_server_settings) { _, _ -> startActivity(Intent(this, ServerSettingsActivity::class.java)) }
            .setNegativeButton(R.string.message_close, null)
            .show()
    }

    private companion object {
        const val WALLPAPER_FADE_MS = 1_200L
        // Same as item_menu_card.xml.
        const val CARD_WIDTH_DP = 126
        const val CARD_HEIGHT_DP = 96
        const val CARD_ROW_HEIGHT_DP = 116
        const val CARD_ROW_PADDING_DP = 10
        // Same as item_photo_tile.xml; the row leaves room for the focused tile to grow.
        const val TILE_WIDTH_DP = 164
        const val TILE_HEIGHT_DP = 214
        const val TILE_ROW_HEIGHT_DP = 246
        const val TILE_ROW_PADDING_DP = 16
        const val FOCUS_PHOTO_DELAY_MS = 450L
        const val FOCUS_RETURN_DELAY_MS = 700L
        const val MINUTE_MS = 60_000L
        const val NIGHT_FROM_MIN = 23 * 60
        const val NIGHT_UNTIL_MIN = 6 * 60
        const val NIGHT_SHADE = 0.3f
        const val NIGHT_FADE_MS = 4_000L
        const val PREFS = "launcher"
        const val KEY_CONNECTED_ONCE = "connected_once"
    }
}
