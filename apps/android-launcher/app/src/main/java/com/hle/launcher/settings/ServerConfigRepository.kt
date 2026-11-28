package com.hle.launcher.settings

import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

class ServerConfigRepository(
    private val dao: ConfigDao,
    private val factoryDefault: String,
) {
    /** The configured server base URL, falling back to the factory default baked into the build. */
    val serverUrl: Flow<String?> = dao.observe(KEY_SERVER_URL).map { it ?: factoryDefault.ifBlank { null } }

    suspend fun current(): String? = dao.get(KEY_SERVER_URL) ?: factoryDefault.ifBlank { null }

    suspend fun save(url: String) {
        val normalized = requireNotNull(ServerUrl.normalize(url)) { "Invalid server URL" }
        dao.put(ConfigEntry(KEY_SERVER_URL, normalized, System.currentTimeMillis()))
    }

    private companion object {
        const val KEY_SERVER_URL = "server.url"
    }
}
