package com.hle.launcher.network

import kotlinx.serialization.Serializable
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST

/** Endpoints of the Hotel Launcher Enterprise REST API (v1) used by the launcher. */
interface PlatformApi {
    @GET("api/v1/health")
    suspend fun health(): HealthResponse

    /** Public endpoint: the enrollment code is the credential. */
    @POST("api/v1/devices/register")
    suspend fun register(@Body body: RegistrationRequest): RegistrationResponse
}

@Serializable
data class HealthResponse(
    val status: String,
    val uptimeSeconds: Long,
    val startedAt: String,
    val version: String,
)

@Serializable
data class RegistrationRequest(
    val enrollmentCode: String,
    val hardwareId: String,
    val manufacturer: String? = null,
    val model: String? = null,
    val androidVersion: String? = null,
    val sdkInt: Int? = null,
    val launcherVersion: String? = null,
)

@Serializable
data class RegistrationResponse(
    val deviceId: String,
    val deviceSecret: String,
    val hotelId: String,
    val hotelName: String,
)

@Serializable
data class ApiErrorBody(val error: ApiError) {
    @Serializable
    data class ApiError(val code: String, val message: String)
}
