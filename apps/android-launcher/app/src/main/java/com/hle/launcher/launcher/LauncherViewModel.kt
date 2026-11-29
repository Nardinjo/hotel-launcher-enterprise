package com.hle.launcher.launcher

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.hle.launcher.container
import com.hle.launcher.fleet.FleetState
import com.hle.launcher.network.ServerStatus
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn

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

    /** Live state of the management connection kept by the fleet service. */
    val fleetState: StateFlow<FleetState> = container.fleetConnection.state

    init {
        // Idempotent; covers the case where the system refused to start the foreground service.
        container.fleetConnection.start()
    }

    private companion object {
        const val PROBE_INTERVAL_MS = 60_000L
    }
}
