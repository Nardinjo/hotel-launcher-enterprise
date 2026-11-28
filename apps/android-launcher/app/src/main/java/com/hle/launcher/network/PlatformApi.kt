package com.hle.launcher.network

import kotlinx.serialization.Serializable
import retrofit2.http.GET

/** Endpoints of the Hotel Launcher Enterprise REST API (v1) used by the launcher. */
interface PlatformApi {
    @GET("api/v1/health")
    suspend fun health(): HealthResponse
}

@Serializable
data class HealthResponse(
    val status: String,
    val uptimeSeconds: Long,
    val startedAt: String,
    val version: String,
)
