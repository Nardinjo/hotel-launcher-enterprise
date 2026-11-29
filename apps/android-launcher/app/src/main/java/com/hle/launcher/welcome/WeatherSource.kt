package com.hle.launcher.welcome

import android.util.Log
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.WeatherReport
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * The hotel's weather for the welcome screen, the menu and the alarm: fetched every half hour while
 * the hotel shows weather. The server caches the forecast for all of the hotel's TVs.
 */
class WeatherSource(
    private val scope: CoroutineScope,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    private val config: Flow<DeviceConfig?>,
) {
    private val _report = MutableStateFlow<WeatherReport?>(null)
    val report: StateFlow<WeatherReport?> = _report

    fun start() {
        scope.launch {
            config.map { it?.welcome?.weather }.distinctUntilChanged().collectLatest { place ->
                if (place == null) {
                    _report.value = null
                    return@collectLatest
                }
                while (true) {
                    fetch()?.let { _report.value = it }
                    delay(REFRESH_MS)
                }
            }
        }
    }

    private suspend fun fetch(): WeatherReport? {
        val c = credentials.current() ?: return null
        return try {
            val response = factory.platformApi(c.serverUrl).deviceWeather("Device ${c.deviceId}:${c.secret}")
            if (response.isSuccessful) response.body() else null
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            Log.w(TAG, "Weather request failed: ${e.message}")
            null
        } catch (e: RuntimeException) {
            Log.w(TAG, "Weather response could not be read", e)
            null
        }
    }

    private companion object {
        const val TAG = "WeatherSource"
        const val REFRESH_MS = 30 * 60_000L
    }
}
