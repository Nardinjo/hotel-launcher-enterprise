package com.hle.launcher.enrollment

import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.PairingAnnouncement
import com.hle.launcher.security.SecretProtector
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import retrofit2.HttpException

/** Where a TV without credentials is in being added to a hotel. */
sealed interface PairingState {
    /** Already added, or there is no server to ask. */
    data object Idle : PairingState

    /** Asking the server to list this TV. */
    data object Announcing : PairingState

    /** Listed in the web admin; staff add it there. `pairingCode` tells it apart from other TVs. */
    data class Waiting(val pairingCode: String) : PairingState

    /** The server could not be reached or refused; tried again shortly. */
    data class Retrying(val message: String) : PairingState
}

/** Result of one round of [PairingRepository.step]. */
sealed interface PairingStep {
    data class Waiting(val pairingCode: String) : PairingStep
    data class Added(val hotelName: String) : PairingStep

    /** The server no longer knows this TV's request (dismissed or expired); it announces itself again. */
    data object Forgotten : PairingStep
    data class Failed(val message: String) : PairingStep
}

/** The request this TV is waiting on, kept across restarts so it stays the same entry in the web admin. */
data class PairingTicket(val serverUrl: String, val pendingId: String, val secret: String, val pairingCode: String)

/** Persists the pairing ticket in Room; the secret, which becomes the device secret, is encrypted. */
class PairingTicketStore(private val dao: ConfigDao, private val protector: SecretProtector) {
    private val json = Json { ignoreUnknownKeys = true }

    suspend fun current(): PairingTicket? = dao.get(KEY)?.let { raw ->
        runCatching {
            val s = json.decodeFromString(Stored.serializer(), raw)
            val secret = protector.decrypt(s.secret) ?: return null
            PairingTicket(s.serverUrl, s.pendingId, secret, s.pairingCode)
        }.getOrNull()
    }

    suspend fun save(t: PairingTicket) {
        val stored = Stored(t.serverUrl, t.pendingId, protector.encrypt(t.secret), t.pairingCode)
        dao.put(ConfigEntry(KEY, json.encodeToString(Stored.serializer(), stored), System.currentTimeMillis()))
    }

    suspend fun clear() = dao.delete(KEY)

    @Serializable
    private data class Stored(val serverUrl: String, val pendingId: String, val secret: String, val pairingCode: String)

    private companion object {
        const val KEY = "pairing.ticket"
    }
}

/**
 * Adds a freshly installed TV to the fleet without any typing: it announces itself to the
 * management server, shows a short code on screen and polls until staff add it to a hotel and room
 * in the web admin. Until then the server gives it no access to anything.
 */
class PairingRepository(
    private val factory: ApiClientFactory,
    private val serverUrls: Flow<String?>,
    private val store: CredentialStore,
    private val tickets: PairingTicketStore,
    private val announcement: suspend () -> PairingAnnouncement,
    private val pollIntervalMs: Long = POLL_INTERVAL_MS,
    private val retryIntervalMs: Long = RETRY_INTERVAL_MS,
) {
    private val _state = MutableStateFlow<PairingState>(PairingState.Idle)
    val state: StateFlow<PairingState> = _state.asStateFlow()

    /** Pairs whenever there is a server and no credentials: on first start, and after the TV is removed. */
    fun start(scope: CoroutineScope) {
        scope.launch {
            combine(serverUrls, store.credentials.map { it != null }) { url, enrolled -> url.takeUnless { enrolled } }
                .distinctUntilChanged()
                .collectLatest { url ->
                    if (url == null) {
                        _state.value = PairingState.Idle
                        return@collectLatest
                    }
                    pairWith(url)
                }
        }
    }

    private suspend fun pairWith(url: String) {
        if (tickets.current()?.serverUrl != url) _state.value = PairingState.Announcing
        while (true) {
            when (val step = step(url)) {
                is PairingStep.Added -> {
                    _state.value = PairingState.Idle
                    return
                }
                is PairingStep.Waiting -> {
                    _state.value = PairingState.Waiting(step.pairingCode)
                    delay(pollIntervalMs)
                }
                PairingStep.Forgotten -> {
                    _state.value = PairingState.Announcing
                    delay(pollIntervalMs)
                }
                is PairingStep.Failed -> {
                    _state.value = PairingState.Retrying(step.message)
                    delay(retryIntervalMs)
                }
            }
        }
    }

    /** One round: announce when there is no ticket for this server, otherwise ask whether the TV was added. */
    suspend fun step(url: String): PairingStep {
        val api = factory.platformApi(url)
        return try {
            val ticket = tickets.current()?.takeIf { it.serverUrl == url }
            if (ticket == null) {
                val issued = api.announce(announcement())
                tickets.save(PairingTicket(url, issued.pendingId, issued.pendingSecret, issued.pairingCode))
                return PairingStep.Waiting(issued.pairingCode)
            }
            // Staff find a waiting TV by its address, so send the one it has now with every poll.
            val status = api.pairingStatus("Pending ${ticket.pendingId}:${ticket.secret}", announcement().ipAddress)
            val deviceId = status.deviceId
            if (status.status == "claimed" && deviceId != null) {
                val hotelName = status.hotelName.orEmpty()
                // The secret the TV announced itself with is its device secret from now on.
                store.save(DeviceCredentials(url, deviceId, ticket.secret, status.hotelId.orEmpty(), hotelName))
                tickets.clear()
                PairingStep.Added(hotelName)
            } else {
                PairingStep.Waiting(status.pairingCode ?: ticket.pairingCode)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: HttpException) {
            if (e.code() == 401) {
                tickets.clear()
                PairingStep.Forgotten
            } else {
                PairingStep.Failed("HTTP ${e.code()}")
            }
        } catch (e: IOException) {
            PairingStep.Failed(e.message ?: e.javaClass.simpleName)
        } catch (e: kotlinx.serialization.SerializationException) {
            PairingStep.Failed("Unexpected server response")
        }
    }

    companion object {
        const val POLL_INTERVAL_MS = 5_000L
        const val RETRY_INTERVAL_MS = 30_000L
    }
}
