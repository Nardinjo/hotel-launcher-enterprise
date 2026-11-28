package com.hle.launcher.network

import kotlinx.serialization.Serializable
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST

/** Endpoints of the Hotel Launcher Enterprise REST API (v1) used by the launcher. */
interface PlatformApi {
    @GET("api/v1/health")
    suspend fun health(): HealthResponse

    /** Public endpoint: the enrollment code is the credential. */
    @POST("api/v1/devices/register")
    suspend fun register(@Body body: RegistrationRequest): RegistrationResponse

    /** Guest home screen configuration. `authorization` is "Device <deviceId>:<secret>". */
    @GET("api/v1/device/config")
    suspend fun deviceConfig(@Header("Authorization") authorization: String): DeviceConfig
}

@Serializable
data class DeviceConfig(
    val device: Device,
    val hotel: Hotel? = null,
    val room: Room? = null,
    /** The guest checked in to this TV's room, if any. */
    val guest: Guest? = null,
    /** Look of the home screen from the hotel's published theme; absent on servers before Phase 7. */
    val branding: Branding? = null,
    val generatedAt: String,
) {
    @Serializable
    data class Branding(
        val themeId: String? = null,
        val version: Int? = null,
        val backgroundColor: String = "#0F172A",
        val textColor: String = "#FFFFFF",
        val accentColor: String = "#2563EB",
        val overlayPercent: Int = 35,
        val font: String = "sans",
        val layout: String = "left",
        val clockFormat: String = "24h",
        val showClock: Boolean = true,
        val showRoomNumber: Boolean = true,
        val showWifi: Boolean = true,
        val showCheckout: Boolean = true,
        val wallpaperUrls: List<String> = emptyList(),
        val slideshowSeconds: Int = 30,
    )

    @Serializable
    data class Device(val id: String, val name: String)

    @Serializable
    data class Hotel(
        val id: String,
        val name: String,
        val timezone: String,
        val phone: String = "",
        val defaultLanguage: String,
        val guestLanguages: List<String> = emptyList(),
        val welcomeMessages: Map<String, String> = emptyMap(),
        val checkInTime: String,
        val checkOutTime: String,
        val wifiSsid: String = "",
        val wifiPassword: String = "",
        val logoUrl: String? = null,
        val accentColor: String,
    )

    @Serializable
    data class Room(val id: String, val number: String, val floor: String = "")

    @Serializable
    data class Guest(
        val name: String,
        /** Preferred TV language, or null for the hotel default. */
        val language: String? = null,
        /** Hotel-local date, YYYY-MM-DD. */
        val departureDate: String? = null,
    )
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
