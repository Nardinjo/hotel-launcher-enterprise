package com.hle.launcher

import android.app.Application
import com.hle.launcher.analytics.UsageRecorder
import com.hle.launcher.apps.AppManager
import com.hle.launcher.apps.LocalAdb
import com.hle.launcher.assist.ActivityTracker
import com.hle.launcher.assist.AssistController
import com.hle.launcher.assist.KeyPresser
import com.hle.launcher.assist.LogCollector
import com.hle.launcher.assist.ScreenCapturer
import com.hle.launcher.branding.MediaCache
import com.hle.launcher.commands.AndroidDeviceControls
import com.hle.launcher.commands.CommandExecutor
import com.hle.launcher.commands.ManagementMode
import com.hle.launcher.database.AppDatabase
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.enrollment.PairingRepository
import com.hle.launcher.enrollment.PairingTicketStore
import com.hle.launcher.fleet.DeviceIdentity
import com.hle.launcher.fleet.FleetConnection
import com.hle.launcher.fleet.FleetService
import com.hle.launcher.fleet.MetricsCollector
import com.hle.launcher.fleet.NetworkWatcher
import com.hle.launcher.guest.GuestConfigRepository
import com.hle.launcher.home.HomeKeeper
import com.hle.launcher.branding.WallpaperLoader
import com.hle.launcher.guest.LogoLoader
import com.hle.launcher.iptv.IptvRepository
import com.hle.launcher.lan.LanSetup
import com.hle.launcher.messages.MessageCenter
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.ServerHealthWorker
import com.hle.launcher.network.ServerProbe
import com.hle.launcher.ota.OtaManager
import com.hle.launcher.security.KeystoreSecretProtector
import com.hle.launcher.settings.ServerConfigRepository
import com.hle.launcher.signage.SignageController
import com.hle.launcher.signage.SignageLibrary
import com.hle.launcher.alarm.WakeUpAlarms
import com.hle.launcher.welcome.WeatherSource
import com.hle.launcher.welcome.WelcomeTrigger
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class HotelLauncherApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        registerActivityLifecycleCallbacks(container.activityTracker)
        HomeKeeper.claimHome(this)
        HomeKeeper.watchPowerOn(this, container.activityTracker)
        ServerHealthWorker.schedule(this)
        // Some TVs (many TCL, Hisense, Xiaomi builds) never tell apps the TV started, and on others
        // Hotel Launcher is not the home screen, so neither the boot broadcast nor the home screen
        // would connect the TV. Connect whenever Android starts the launcher for any reason.
        container.fleetConnection.start()
        FleetService.start(this)
    }
}

/** Manual dependency container; one instance per process. */
class AppContainer(app: Application) {
    val database: AppDatabase = AppDatabase.build(app)
    val serverConfig = ServerConfigRepository(database.configDao(), BuildConfig.DEFAULT_SERVER_URL)
    val apiClientFactory = ApiClientFactory(userAgent = "HotelLauncher/${BuildConfig.VERSION_NAME}", cacheDir = app.cacheDir)
    val serverProbe = ServerProbe(apiClientFactory)

    /** Lives as long as the process; used for the management connection. */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val credentials = CredentialStore(database.configDao(), KeystoreSecretProtector())
    val deviceIdentity = DeviceIdentity(app, database.configDao())
    private val metricsCollector = MetricsCollector(app)
    /** The router may give the TV another address at any time (DHCP); the TV then reconnects from it. */
    val networkWatcher = NetworkWatcher(app).also { it.start() }

    /** Without credentials the TV asks to be added and waits for staff to add it in the web admin. */
    val pairing = PairingRepository(
        factory = apiClientFactory,
        serverUrls = serverConfig.serverUrl,
        store = credentials,
        tickets = PairingTicketStore(database.configDao(), KeystoreSecretProtector()),
        announcement = { deviceIdentity.announcement(metricsCollector.localIpAddress()) },
    )
    val guestConfig = GuestConfigRepository(database.configDao(), credentials, apiClientFactory)
    val iptv = IptvRepository(database.configDao(), credentials, apiClientFactory, app.filesDir)
    val logoLoader = LogoLoader(apiClientFactory.http, app.cacheDir)
    val wallpaperLoader = WallpaperLoader(apiClientFactory.http, app.cacheDir)
    val activityTracker = ActivityTracker()
    /** adb on the TV itself: installs silently once the TV allowed the launcher's key. */
    val localAdb = LocalAdb(app, appScope).also { it.start() }
    val deviceControls = AndroidDeviceControls(app, activityTracker, localAdb)
    /** Sets up other TVs on this TV's network for the web admin. */
    val lanSetup = LanSetup(app, appScope, credentials, apiClientFactory, localAdb) { metricsCollector.localIpAddress() }
    val commandExecutor = CommandExecutor(deviceControls, localAdb, lanSetup) { guestConfig.refresh() }
    val assist = AssistController(
        context = app,
        scope = appScope,
        tracker = activityTracker,
        capturer = ScreenCapturer(activityTracker, localAdb),
        keys = KeyPresser(app, activityTracker, deviceControls),
        logs = LogCollector(),
        adb = localAdb,
    )
    val fleetConnection = FleetConnection(
        scope = appScope,
        store = credentials,
        metrics = metricsCollector,
        json = apiClientFactory.json,
        onConfigChanged = { guestConfig.refresh() },
        commands = commandExecutor,
        assist = assist,
        managementMode = { runCatching { deviceControls.managementMode().wire }.getOrNull() },
        networkMoves = networkWatcher.moves,
    )

    val apps = AppManager(app, appScope, credentials, apiClientFactory, guestConfig.config, localAdb) {
        deviceControls.managementMode() == ManagementMode.DEVICE_OWNER
    }
    val appIcons = MediaCache(apiClientFactory.http, app.cacheDir, "app-icons")

    /** Whether the home screen is in front. */
    val homeVisible = MutableStateFlow(false)

    /** Signage and screensaver playlists, stored on the TV so they play offline. */
    val signageLibrary = SignageLibrary(appScope, credentials, guestConfig.config, apiClientFactory.http, File(app.filesDir, "signage"))
    val signage = SignageController(app, appScope, signageLibrary, homeVisible)

    /** Nobody is using the TV: the home screen, signage or the screensaver is showing. Launcher updates wait for it. */
    val unattended = combine(homeVisible, signage.showing) { home, playing -> home || playing }
        .stateIn(appScope, SharingStarted.Eagerly, false)
    val ota = OtaManager(app, appScope, credentials, apiClientFactory, guestConfig.config, unattended, BuildConfig.VERSION_CODE, localAdb) {
        deviceControls.managementMode() == ManagementMode.DEVICE_OWNER
    }

    /** Messages and emergency broadcasts from the hotel. */
    val messages = MessageCenter(app, appScope, credentials, apiClientFactory, guestConfig.config, unattended)

    /** Opens the welcome screen when the TV is switched on; remembers the guest's language. */
    val welcomeTrigger = WelcomeTrigger(app)
    val welcomeImages = MediaCache(apiClientFactory.http, app.cacheDir, "welcome")

    /** The hotel's weather for the welcome screen, the menu and the alarm. */
    val weather = WeatherSource(appScope, credentials, apiClientFactory, guestConfig.config)

    /** Arms the room's wake-up alarm on this TV and rings it. */
    val wakeUp = WakeUpAlarms(app, appScope, credentials, apiClientFactory, guestConfig.config)

    /** What guests watch and open, uploaded for the hotel's analytics. */
    val usage = UsageRecorder(appScope, database.usageDao(), credentials, apiClientFactory)

    init {
        pairing.start(appScope)
        messages.start()
        usage.start()
        signageLibrary.start()
        signage.start()
        weather.start()
        wakeUp.start()
        // Keep the live TV channels and guide in step with the hotel's configuration.
        appScope.launch { guestConfig.config.map { it?.iptv }.distinctUntilChanged().collect { iptv.sync(it) } }
        // Install the hotel's apps and report what this TV has.
        apps.start()
        // Update the launcher itself when a campaign offers a newer build.
        ota.start()
    }
}

val Application.container: AppContainer get() = (this as HotelLauncherApp).container
