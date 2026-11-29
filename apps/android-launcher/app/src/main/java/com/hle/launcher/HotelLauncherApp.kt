package com.hle.launcher

import android.app.Application
import com.hle.launcher.database.AppDatabase
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.ServerHealthWorker
import com.hle.launcher.network.ServerProbe
import com.hle.launcher.settings.ServerConfigRepository

class HotelLauncherApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        ServerHealthWorker.schedule(this)
    }
}

/** Manual dependency container; one instance per process. */
class AppContainer(app: Application) {
    val database: AppDatabase = AppDatabase.build(app)
    val serverConfig = ServerConfigRepository(database.configDao(), BuildConfig.DEFAULT_SERVER_URL)
    val apiClientFactory = ApiClientFactory(userAgent = "HotelLauncher/${BuildConfig.VERSION_NAME}")
    val serverProbe = ServerProbe(apiClientFactory)
}

val Application.container: AppContainer get() = (this as HotelLauncherApp).container
