package com.hle.launcher.fleet

import android.util.Log
import com.hle.launcher.assist.AssistController
import com.hle.launcher.commands.CommandExecutor
import com.hle.launcher.commands.CommandResult
import com.hle.launcher.commands.CommandWire
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.enrollment.DeviceCredentials
import io.socket.client.Ack
import io.socket.client.IO
import io.socket.client.Socket
import io.socket.engineio.client.transports.WebSocket
import java.net.URI
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import org.json.JSONObject

sealed interface FleetState {
    /** No credentials. `revoked` is true when the server rejected the ones this TV had. */
    data class NotEnrolled(val revoked: Boolean = false) : FleetState
    data class Connecting(val hotelName: String) : FleetState
    data class Connected(val hotelName: String, val status: String?, val lastHeartbeatAt: Long?) : FleetState
    data class Disconnected(val hotelName: String, val reason: String) : FleetState
}

/**
 * Keeps this TV connected to the server's /device namespace while it is enrolled and sends a
 * heartbeat with health metrics at the interval the server asks for. Socket.IO reconnects with
 * backoff after network drops; server-side rejections are handled here.
 *
 * The server knows the TV by its device id and secret, never by its address, so a new address from
 * the hotel's router (DHCP) needs no setup: on [networkMoves] the TV checks its connection still
 * answers and otherwise reconnects at once from the new address, then reports that address.
 */
class FleetConnection(
    private val scope: CoroutineScope,
    private val store: CredentialStore,
    private val metrics: MetricsCollector,
    private val json: Json,
    /** Called when the server confirms the connection and whenever it says the configuration changed. */
    private val onConfigChanged: suspend () -> Unit,
    private val commands: CommandExecutor,
    /** Remote assistance sessions run over this connection. */
    private val assist: AssistController,
    /** Reported in heartbeats; see ManagementMode. */
    private val managementMode: () -> String?,
    /** Emits when the TV moved to another network or got another address; see NetworkWatcher. */
    private val networkMoves: Flow<String> = emptyFlow(),
) {
    private val _state = MutableStateFlow<FleetState>(FleetState.NotEnrolled())
    val state: StateFlow<FleetState> = _state.asStateFlow()
    private var started = false
    @Volatile private var revoked = false
    /** When the server last answered a heartbeat (elapsed counter, not wall clock). */
    @Volatile private var heartbeatAnswers = 0L

    @Synchronized
    fun start() {
        if (started) return
        started = true
        scope.launch {
            store.credentials.distinctUntilChanged().collectLatest { credentials ->
                if (credentials == null) {
                    _state.value = FleetState.NotEnrolled(revoked)
                } else {
                    revoked = false
                    runSession(credentials)
                }
            }
        }
    }

    private suspend fun runSession(c: DeviceCredentials) {
        _state.value = FleetState.Connecting(c.hotelName)
        val socket = createSocket(c)
        var heartbeatJob: Job? = null
        var retryJob: Job? = null

        socket.on(Socket.EVENT_CONNECT) {
            retryJob?.cancel()
            _state.value = FleetState.Connected(c.hotelName, null, null)
        }
        socket.on(EVENT_REGISTERED) { args ->
            val interval = (args.firstOrNull() as? JSONObject)?.optInt("heartbeatIntervalSeconds", DEFAULT_INTERVAL) ?: DEFAULT_INTERVAL
            scope.launch { onConfigChanged() }
            heartbeatJob?.cancel()
            heartbeatJob = scope.launch {
                while (isActive) {
                    sendHeartbeat(socket, c)
                    delay(interval.coerceIn(5, 600) * 1000L)
                }
            }
        }
        socket.on(EVENT_CONFIG_CHANGED) {
            scope.launch { onConfigChanged() }
        }
        socket.on(EVENT_COMMAND) { args ->
            val ack = args.lastOrNull() as? Ack
            val request = (args.firstOrNull() as? JSONObject)?.let(CommandWire::parse)
            if (ack == null) return@on
            if (request == null) {
                ack.call(CommandWire.answer(CommandResult.fail("INVALID_COMMAND", "Malformed command")))
                return@on
            }
            scope.launch {
                val result = commands.execute(request)
                Log.i(TAG, "Command ${request.type} ${if (result.succeeded) "succeeded" else "failed: ${result.code}"}")
                ack.call(CommandWire.answer(result))
                result.afterAnswer?.let { action ->
                    // Give the answer time to leave the socket before, e.g., restarting.
                    delay(AFTER_ANSWER_DELAY_MS)
                    runCatching(action).onFailure { Log.e(TAG, "Post-command action failed", it) }
                }
            }
        }
        assist.attach(socket)
        socket.on(Socket.EVENT_DISCONNECT) { args ->
            heartbeatJob?.cancel()
            // The server ends any assistance session when the TV disconnects.
            assist.stop()
            val reason = args.firstOrNull()?.toString() ?: "disconnected"
            _state.value = FleetState.Disconnected(c.hotelName, reason)
            if (reason == SERVER_DISCONNECT) {
                // Socket.IO never reconnects by itself after the server closed the connection (a
                // server restart or a brief database fault), which left such TVs offline until they
                // were switched off and on. Connect again; a TV removed in the web admin is then
                // refused and goes back to the pairing screen.
                retryJob?.cancel()
                retryJob = scope.launch {
                    delay(RETRY_AFTER_SERVER_ERROR_MS)
                    if (!socket.connected()) socket.connect()
                }
            }
        }
        socket.on(Socket.EVENT_CONNECT_ERROR) { args ->
            val error = args.firstOrNull()
            val code = (error as? JSONObject)?.optJSONObject("data")?.optString("code")
            when {
                code == CODE_UNAUTHORIZED -> {
                    // Removed in the admin, or re-enrolled from another install: start over.
                    Log.w(TAG, "Server rejected this TV's credentials")
                    revoked = true
                    scope.launch { store.clear() }
                }
                error is JSONObject -> {
                    // A middleware rejection disables automatic reconnection, so retry ourselves.
                    _state.value = FleetState.Disconnected(c.hotelName, error.optString("message"))
                    retryJob?.cancel()
                    retryJob = scope.launch {
                        delay(RETRY_AFTER_SERVER_ERROR_MS)
                        if (!socket.connected()) socket.connect()
                    }
                }
                else -> _state.value = FleetState.Disconnected(c.hotelName, (error as? Exception)?.message ?: "connection failed")
            }
        }

        socket.connect()
        val networkJob = scope.launch {
            networkMoves.collectLatest { ip ->
                if (socket.connected()) {
                    // A connection opened from the old address usually dies without a word: only an
                    // answer proves it still works. The heartbeat also tells the server the new address.
                    val before = heartbeatAnswers
                    sendHeartbeat(socket, c)
                    delay(MOVE_CHECK_MS)
                    if (heartbeatAnswers != before) return@collectLatest
                }
                Log.i(TAG, "Network moved (now $ip): reconnecting")
                retryJob?.cancel()
                socket.disconnect()
                socket.connect()
            }
        }
        try {
            awaitCancellation()
        } finally {
            networkJob.cancel()
            heartbeatJob?.cancel()
            retryJob?.cancel()
            assist.detach(socket)
            socket.off()
            socket.close()
        }
    }

    private fun sendHeartbeat(socket: Socket, c: DeviceCredentials) {
        val payload = runCatching { metrics.collect().copy(managementMode = managementMode()) }.getOrElse {
            Log.w(TAG, "Collecting metrics failed", it)
            return
        }
        val body = JSONObject(json.encodeToString(HeartbeatPayload.serializer(), payload))
        socket.emit(EVENT_HEARTBEAT, arrayOf<Any>(body), Ack { args ->
            val ack = args.firstOrNull() as? JSONObject
            if (ack?.optBoolean("ok") == true) {
                heartbeatAnswers++
                _state.value = FleetState.Connected(c.hotelName, ack.optString("status").ifBlank { null }, System.currentTimeMillis())
            } else {
                Log.w(TAG, "Heartbeat rejected: ${ack?.optString("error")}")
            }
        })
    }

    private fun createSocket(c: DeviceCredentials): Socket {
        val base = URI(c.serverUrl)
        val origin = URI(base.scheme, null, base.host, base.port, null, null, null).toString()
        val prefix = base.rawPath.orEmpty().trimEnd('/')
        val options = IO.Options.builder()
            .setPath("$prefix/socket.io")
            .setTransports(arrayOf(WebSocket.NAME))
            .setAuth(mapOf("deviceId" to c.deviceId, "secret" to c.secret))
            .setReconnection(true)
            .setReconnectionDelay(2_000)
            .setReconnectionDelayMax(60_000)
            .setRandomizationFactor(0.5)
            .build()
        return IO.socket(URI.create("$origin$NAMESPACE"), options)
    }

    private companion object {
        const val TAG = "FleetConnection"
        const val NAMESPACE = "/device"
        const val EVENT_REGISTERED = "registered"
        const val EVENT_HEARTBEAT = "heartbeat"
        const val EVENT_CONFIG_CHANGED = "configChanged"
        const val EVENT_COMMAND = "command"
        const val AFTER_ANSWER_DELAY_MS = 1_000L
        const val CODE_UNAUTHORIZED = "DEVICE_UNAUTHORIZED"
        const val DEFAULT_INTERVAL = 30
        const val RETRY_AFTER_SERVER_ERROR_MS = 15_000L
        /** Socket.IO's reason when the server, not the network, ended the connection. */
        const val SERVER_DISCONNECT = "io server disconnect"
        /** How long a heartbeat answer may take after a network move before the TV reconnects. */
        const val MOVE_CHECK_MS = 8_000L
    }
}
