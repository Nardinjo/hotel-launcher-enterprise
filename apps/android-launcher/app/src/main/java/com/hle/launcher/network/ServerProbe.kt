package com.hle.launcher.network

import kotlinx.coroutines.CancellationException

sealed interface ServerStatus {
    data object NotConfigured : ServerStatus
    data class Checking(val url: String) : ServerStatus
    data class Online(val url: String, val version: String) : ServerStatus
    data class Offline(val url: String, val reason: String) : ServerStatus
}

/** Checks whether a management server answers its health endpoint. */
class ServerProbe(private val factory: ApiClientFactory) {
    suspend fun check(url: String): ServerStatus = try {
        val health = factory.platformApi(url).health()
        if (health.status == "ok") ServerStatus.Online(url, health.version)
        else ServerStatus.Offline(url, "Server reported status ${health.status}")
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        ServerStatus.Offline(url, e.message ?: e.javaClass.simpleName)
    }
}
