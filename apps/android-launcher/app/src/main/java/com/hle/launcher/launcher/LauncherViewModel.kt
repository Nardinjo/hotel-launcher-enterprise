package com.hle.launcher.launcher

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.hle.launcher.R
import com.hle.launcher.apps.AppPlan
import com.hle.launcher.branding.ThemeStyle
import com.hle.launcher.container
import com.hle.launcher.enrollment.PairingState
import com.hle.launcher.guest.GuestContent
import com.hle.launcher.fleet.FleetState
import com.hle.launcher.network.ServerStatus
import com.hle.launcher.welcome.WelcomePlan
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
import java.util.Locale

@OptIn(ExperimentalCoroutinesApi::class)
class LauncherViewModel(app: Application) : AndroidViewModel(app) {
    private val container = app.container

    /** Re-probes the configured server every minute while the home screen is visible. */
    val serverStatus: StateFlow<ServerStatus> = container.serverConfig.serverUrl
        .flatMapLatest { url ->
            flow {
                if (url == null) {
                    emit(ServerStatus.NotConfigured)
                    return@flow
                }
                emit(ServerStatus.Checking(url))
                while (true) {
                    emit(container.serverProbe.check(url))
                    delay(PROBE_INTERVAL_MS)
                }
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ServerStatus.NotConfigured)

    /** How far a TV without credentials is in being added to a hotel. */
    val pairing: StateFlow<PairingState> = container.pairing.state

    /** Live state of the management connection kept by the fleet service. */
    val fleetState: StateFlow<FleetState> = container.fleetConnection.state

    /** Hotel content for the home screen; null until the TV is enrolled and has loaded its configuration. */
    val guestContent: StateFlow<GuestContent?> = combine(container.credentials.credentials, container.guestConfig.config, container.welcomeTrigger.picked) { creds, config, picked ->
        if (creds == null || config == null) null
        else {
            // The language picked on the welcome screen holds for the rest of that stay.
            val language = picked?.takeIf { it.stayKey == WelcomePlan.stayKey(config.guest) }?.language
            GuestContent.from(config, creds.serverUrl, Locale.getDefault().toLanguageTag(), language) { name -> app.getString(R.string.welcome_default, name) }
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    /** Whether the hotel has a welcome screen, for the Hotel guide button. */
    val hasWelcome: StateFlow<Boolean> = container.guestConfig.config
        .map { it?.welcome != null }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    /** Whether the hotel has live TV channels, for the Watch TV button. */
    val hasLiveTv: StateFlow<Boolean> = container.guestConfig.config
        .map { (it?.iptv?.channelCount ?: 0) > 0 }
        .distinctUntilChanged()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    /** The hotel's apps this TV has, for the home screen row, with their dashboard icons. */
    val homeApps: StateFlow<List<HomeTile>> = combine(container.credentials.credentials, container.guestConfig.config, container.apps.installed) { creds, config, installed ->
        val base = creds?.serverUrl?.trimEnd('/')
        val absolute = { path: String? -> path?.let { if (it.startsWith("http") || base == null) it else base + it } }
        val all = config?.apps.orEmpty()
        val shown = AppPlan.homeApps(all, installed, app.packageName).map { TileSource(it.packageName, it.label, absolute(it.iconUrl)) }
        shown to all.mapNotNull { absolute(it.iconUrl) }
    }
        .distinctUntilChanged()
        .mapLatest { (shown, allIcons) ->
            container.appIcons.retainOnly(allIcons)
            shown.map { t -> HomeTile(t.packageName, t.label, t.iconUrl?.let { container.appIcons.file(it) }?.let { BitmapFactory.decodeFile(it.path) }) }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private data class TileSource(val packageName: String, val label: String, val iconUrl: String?)

    /** Opens an app from the home screen; false when Android has no way to start it. */
    fun launch(packageName: String): Boolean = container.deviceControls.launchApp(packageName)

    /** Logo bitmap for the current content; reloaded only when the URL changes. */
    val logo: StateFlow<Bitmap?> = guestContent
        .map { it?.logoUrl }
        .distinctUntilChanged()
        .mapLatest { url -> url?.let { container.logoLoader.load(it) } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    /** Colours, font and layout of the hotel's published theme. */
    val style: StateFlow<ThemeStyle> = combine(container.credentials.credentials, container.guestConfig.config) { creds, config ->
        if (creds == null || config == null) ThemeStyle.DEFAULT else ThemeStyle.from(config.branding, creds.serverUrl)
    }.distinctUntilChanged().stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ThemeStyle.DEFAULT)

    /** The wallpaper on screen, advancing through the theme's slideshow; null when the theme has none. */
    val wallpaper: StateFlow<Bitmap?> = style
        .map { it.wallpaperUrls to it.slideshowMillis }
        .distinctUntilChanged()
        .flatMapLatest { (urls, slideMillis) ->
            flow {
                val files = container.wallpaperLoader.prepare(urls)
                if (files.isEmpty()) {
                    emit(null)
                    return@flow
                }
                val metrics = app.resources.displayMetrics
                var index = 0
                while (true) {
                    emit(container.wallpaperLoader.decode(files[index], metrics.widthPixels, metrics.heightPixels))
                    if (files.size < 2 || slideMillis == 0L) break
                    delay(slideMillis)
                    index = (index + 1) % files.size
                }
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        // Idempotent; covers the case where the system refused to start the foreground service.
        container.fleetConnection.start()
    }

    private companion object {
        const val PROBE_INTERVAL_MS = 60_000L
    }
}
