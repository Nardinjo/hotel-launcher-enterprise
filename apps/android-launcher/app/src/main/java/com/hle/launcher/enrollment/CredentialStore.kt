package com.hle.launcher.enrollment

import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import com.hle.launcher.security.SecretProtector
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Identity the server issued to this TV at enrollment. */
data class DeviceCredentials(
    val serverUrl: String,
    val deviceId: String,
    val secret: String,
    val hotelId: String,
    val hotelName: String,
)

/** Persists the TV's credentials in Room; the secret is encrypted with a Keystore key. */
class CredentialStore(
    private val dao: ConfigDao,
    private val protector: SecretProtector,
) {
    private val json = Json { ignoreUnknownKeys = true }

    val credentials: Flow<DeviceCredentials?> = dao.observe(KEY).map { raw -> raw?.let(::decode) }

    suspend fun current(): DeviceCredentials? = dao.get(KEY)?.let(::decode)

    suspend fun save(c: DeviceCredentials) {
        val stored = Stored(c.serverUrl, c.deviceId, protector.encrypt(c.secret), c.hotelId, c.hotelName)
        dao.put(ConfigEntry(KEY, json.encodeToString(Stored.serializer(), stored), System.currentTimeMillis()))
    }

    suspend fun clear() = dao.delete(KEY)

    /** Credentials belong to one server; pointing the TV elsewhere means enrolling again. */
    suspend fun clearIfServerChanged(serverUrl: String) {
        val current = current() ?: return
        if (current.serverUrl != serverUrl) clear()
    }

    private fun decode(raw: String): DeviceCredentials? = runCatching {
        val s = json.decodeFromString(Stored.serializer(), raw)
        val secret = protector.decrypt(s.secret) ?: return null
        DeviceCredentials(s.serverUrl, s.deviceId, secret, s.hotelId, s.hotelName)
    }.getOrNull()

    @Serializable
    private data class Stored(
        val serverUrl: String,
        val deviceId: String,
        val secret: String,
        val hotelId: String,
        val hotelName: String,
    )

    private companion object {
        const val KEY = "device.credentials"
    }
}
