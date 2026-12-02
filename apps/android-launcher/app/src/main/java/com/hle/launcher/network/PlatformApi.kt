package com.hle.launcher.network

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/** Endpoints of the Hotel Launcher Enterprise REST API (v1) used by the launcher. */
interface PlatformApi {
    @GET("api/v1/health")
    suspend fun health(): HealthResponse

    /** Public: a new TV announces itself and waits, with no access, until staff add it in the web admin. */
    @POST("api/v1/device/pairing")
    suspend fun announce(@Body body: PairingAnnouncement): PairingTicketResponse

    /**
     * Whether staff added this TV yet. `authorization` is "Pending <pendingId>:<secret>".
     * `ipAddress` is the TV's address on the hotel network now: the router may have given it another.
     */
    @GET("api/v1/device/pairing")
    suspend fun pairingStatus(
        @Header("Authorization") authorization: String,
        @Query("ipAddress") ipAddress: String?,
    ): PairingStatusResponse

    /** Guest home screen configuration. `authorization` is "Device <deviceId>:<secret>". */
    @GET("api/v1/device/config")
    suspend fun deviceConfig(@Header("Authorization") authorization: String): DeviceConfig

    /** Enabled channels of the hotel's lineup, in number order. */
    @GET("api/v1/device/channels")
    suspend fun deviceChannels(@Header("Authorization") authorization: String): ChannelList

    /** Programme guide for the lineup's channels, from an hour ago. */
    @GET("api/v1/device/epg")
    suspend fun deviceGuide(@Header("Authorization") authorization: String, @Query("hours") hours: Int): Guide

    /** Other TVs found on this TV's network, or a step of setting one up; answers 204. */
    @POST("api/v1/device/lan/report")
    suspend fun reportLan(@Header("Authorization") authorization: String, @Body body: LanReport): Response<Unit>

    /** Progress of a launcher update; answers 204. */
    @POST("api/v1/device/ota/report")
    suspend fun reportOta(@Header("Authorization") authorization: String, @Body body: OtaReport): Response<Unit>

    /** The guest opened a message; answers 204. */
    @POST("api/v1/device/messages/{id}/read")
    suspend fun markMessageRead(@Header("Authorization") authorization: String, @Path("id") id: String): Response<Unit>

    /** What the TV has installed of its hotel's apps; answers 204. */
    @POST("api/v1/device/apps/report")
    suspend fun reportApps(@Header("Authorization") authorization: String, @Body body: AppReport): Response<Unit>

    /** Current weather for the hotel's welcome screen; 204 when the hotel shows none. */
    @GET("api/v1/device/weather")
    suspend fun deviceWeather(@Header("Authorization") authorization: String): Response<WeatherReport>

    /** The guest asked reception to call the room. */
    @POST("api/v1/device/reception-call")
    suspend fun receptionCall(@Header("Authorization") authorization: String): ReceptionCallResult

    @PUT("api/v1/device/alarm")
    suspend fun setAlarm(@Header("Authorization") authorization: String, @Body body: AlarmRequest): DeviceConfig.WakeUpAlarm

    @DELETE("api/v1/device/alarm")
    suspend fun clearAlarm(@Header("Authorization") authorization: String): Response<Unit>

    @POST("api/v1/device/alarm/rang")
    suspend fun alarmRang(@Header("Authorization") authorization: String, @Body body: AlarmRang): Response<Unit>

    /** Viewing sessions and app launches recorded on this TV; repeats are recognised by id. */
    @POST("api/v1/device/usage")
    suspend fun uploadUsage(@Header("Authorization") authorization: String, @Body body: UsageUpload): Response<Unit>
}

@Serializable
data class AlarmRequest(val time: String, val repeatDaily: Boolean)

@Serializable
data class AlarmRang(val alarmId: String)

@Serializable
data class WeatherReport(
    val temperature: Int,
    val high: Int? = null,
    val low: Int? = null,
    /** celsius or fahrenheit. */
    val unit: String = "celsius",
    /** clear, partly_cloudy, cloudy, fog, drizzle, rain, snow, showers or thunderstorm. */
    val condition: String,
    val isDay: Boolean = true,
    val observedAt: String = "",
)

@Serializable
data class ReceptionCallResult(
    /** requested, or pending while an earlier request is still open. */
    val status: String,
)

@Serializable
data class UsageUpload(val events: List<Event>) {
    @Serializable
    data class Event(
        val id: String,
        /** channel or app. */
        val kind: String,
        /** Channel id or package name. */
        val subject: String,
        val label: String,
        val startedAt: String,
        val seconds: Int,
    )
}

@Serializable
data class LanReport(val scan: Scan? = null, val install: Install? = null) {
    @Serializable
    data class Scan(val ownIp: String, val ips: List<String>)

    /** state: connecting, waiting_allow, installing, finishing, done or failed. */
    @Serializable
    data class Install(val ip: String, val state: String, val message: String? = null)
}

@Serializable
data class OtaReport(
    val campaignId: String,
    /** downloading, installing, updated, failed or needs_device_owner. */
    val state: String,
    val error: String? = null,
)

@Serializable
data class AppReport(val apps: List<Entry>) {
    @Serializable
    data class Entry(
        val packageName: String,
        val versionCode: Long?,
        val versionName: String?,
        /** installed, pending, downloading, installing, failed, needs_device_owner or not_installed. */
        val state: String,
        val error: String? = null,
    )
}

@Serializable
data class ChannelList(
    val lineupId: String? = null,
    val version: Int = 0,
    val channels: List<Channel> = emptyList(),
) {
    @Serializable
    data class Channel(
        val id: String,
        val number: Int,
        val name: String,
        val streamUrl: String,
        val logoUrl: String? = null,
        val category: String = "",
        val language: String? = null,
    )
}

@Serializable
data class Guide(
    val lineupId: String? = null,
    val from: String,
    val to: String,
    val programmes: List<Programme> = emptyList(),
) {
    @Serializable
    data class Programme(
        val channelId: String,
        val title: String,
        val description: String = "",
        val category: String = "",
        /** ISO-8601 UTC, e.g. 2026-11-28T17:00:00.000Z. */
        val start: String,
        val end: String,
    )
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
    /** The hotel's live TV lineup; null when it has none (or the server predates Phase 8). */
    val iptv: Iptv? = null,
    /** The hotel's apps in home-screen order; empty on servers before Phase 9. */
    val apps: List<App> = emptyList(),
    /** A launcher update this TV should install in its window; null when there is none. */
    val ota: Ota? = null,
    /** Signage and screensaver schedules for this TV; empty on servers before Phase 13. */
    val media: List<MediaSchedule> = emptyList(),
    /** Messages from the hotel showing now, newest first; empty on servers before Phase 14. */
    val messages: List<Message> = emptyList(),
    /** The hotel's welcome screen; null while it is off (or on servers before the welcome screen). */
    val welcome: Welcome? = null,
    /** The room's wake-up alarm; null when none is set or the hotel does not offer alarms. */
    val wakeUpAlarm: WakeUpAlarm? = null,
    val generatedAt: String,
) {
    /** A room's wake-up alarm: rings at [time] (hotel-local HH:mm) on [date] (YYYY-MM-DD). */
    @Serializable
    data class WakeUpAlarm(
        val id: String,
        val time: String,
        val date: String,
        val repeatDaily: Boolean = false,
        /** Changes whenever the alarm is set again. */
        val updatedAt: String = "",
    )

    /** The power-on welcome screen, resolved by the server. Texts are maps of language code to text. */
    @Serializable
    data class Welcome(
        /** every_power_on, new_guest or never (guest menu only). */
        val showOn: String = "every_power_on",
        val photoUrl: String? = null,
        val showGuestName: Boolean = true,
        val showRoomNumber: Boolean = false,
        val wifi: Wifi? = null,
        val showClock: Boolean = true,
        val weather: Weather? = null,
        val checkOutTime: String? = null,
        val breakfast: Meal? = null,
        val lunch: Meal? = null,
        val dinner: Meal? = null,
        val reception: Reception? = null,
        val tiles: List<Tile> = emptyList(),
        /** Not yet ended; the TV shows today's (WelcomePlan.promotionsForDay). */
        val promotions: List<Promotion> = emptyList(),
        val intro: Intro? = null,
        /** The first is the hotel's default language. */
        val languages: List<String> = emptyList(),
        val languageSwitcher: Boolean = false,
        /** The screen's own words per language: welcome, room, wifi, checkOut, callReception, weather_clear… */
        val labels: Map<String, Map<String, String>> = emptyMap(),
        /** Null when guests cannot set a wake-up alarm on the TV. */
        val alarm: Alarm? = null,
        /** Null when the hotel switched the Streaming card off. */
        val streaming: Streaming? = null,
        /** Null when the opening screen is off (or on servers before 1.2). */
        val opening: Opening? = null,
        /** Show the "Cast to this TV" card. */
        val cast: Boolean = false,
        /** "Welcome back" for returning guests; null when off (or on servers before 1.3). */
        val returning: Returning? = null,
        /** Seasonal welcomes that have not ended; the TV shows the one for today. */
        val seasons: List<Season> = emptyList(),
    ) {
        /** Title and message for a guest who has stayed before (Guest.returning). */
        @Serializable
        data class Returning(val title: Map<String, String> = emptyMap(), val message: Map<String, String> = emptyMap())

        /** A welcome for a season, e.g. Christmas, between two hotel-local dates (YYYY-MM-DD, both included). */
        @Serializable
        data class Season(
            val id: String,
            val title: Map<String, String> = emptyMap(),
            val message: Map<String, String> = emptyMap(),
            val photoUrl: String? = null,
            val startDate: String,
            val endDate: String,
        )

        /** The few seconds of the hotel's logo or name at power-on. */
        @Serializable
        data class Opening(val tagline: Map<String, String> = emptyMap(), val seconds: Int = 4)

        /** A QR code on a tile's page that opens [url] on the guest's phone. */
        @Serializable
        data class Link(val id: String, val label: Map<String, String> = emptyMap(), val url: String)

        @Serializable
        data class Streaming(
            /** Shown first, in this order, when installed. */
            val apps: List<StreamingApp> = emptyList(),
            val showOtherApps: Boolean = true,
            val hiddenPackages: List<String> = emptyList(),
        )

        /** An empty label uses the app's own name on the TV. */
        @Serializable
        data class StreamingApp(val packageName: String, val label: String = "")

        @Serializable
        data class Alarm(
            /** Hotel's alarm music; null uses the TV's own alarm sound. */
            val soundUrl: String? = null,
            val volumePercent: Int = 60,
            val snoozeMinutes: Int = 9,
            val ringMinutes: Int = 10,
        )

        @Serializable
        data class Wifi(val ssid: String, val password: String = "", val security: String = "WPA", val showQr: Boolean = true, val qrPayload: String)

        @Serializable
        data class Weather(val unit: String = "celsius", val locationName: String = "")

        @Serializable
        data class Meal(val startTime: String, val endTime: String, val note: Map<String, String> = emptyMap())

        @Serializable
        data class Reception(val phone: String = "", val extension: String = "", val callButton: Boolean = false)

        @Serializable
        data class Tile(
            val id: String,
            /** about, hotel_info, dining, spa, nearby or custom. */
            val kind: String,
            val title: Map<String, String> = emptyMap(),
            val body: Map<String, String> = emptyMap(),
            val imageUrl: String? = null,
            val items: List<Item> = emptyList(),
            /** QR codes on the tile's page; empty on servers before 1.2. */
            val links: List<Link> = emptyList(),
        )

        @Serializable
        data class Item(val name: Map<String, String> = emptyMap(), val description: Map<String, String> = emptyMap(), val price: String = "")

        @Serializable
        data class Promotion(
            val id: String,
            val title: Map<String, String> = emptyMap(),
            val body: Map<String, String> = emptyMap(),
            val imageUrl: String? = null,
            val startDate: String? = null,
            val endDate: String? = null,
            val daysOfWeek: List<Int> = emptyList(),
            val startTime: String = "00:00",
            val endTime: String = "00:00",
        )

        @Serializable
        data class Intro(
            /** video or music. */
            val mode: String,
            val url: String,
            val volumePercent: Int = 30,
            val maxSeconds: Int = 60,
        )
    }

    @Serializable
    data class Message(
        val id: String,
        /** "message" or "emergency". */
        val kind: String,
        /** In the guest's language, with their name and room filled in. */
        val title: String,
        val body: String,
        /** ISO-8601 UTC. */
        val sentAt: String,
        val expiresAt: String,
        val read: Boolean = false,
    )

    @Serializable
    data class MediaSchedule(
        val id: String,
        /** "signage" or "screensaver". */
        val placement: String,
        /** Hotel-local YYYY-MM-DD; null for open-ended. */
        val startDate: String? = null,
        val endDate: String? = null,
        /** 0 = Sunday. */
        val daysOfWeek: List<Int>,
        /** Hotel-local "HH:MM"; equal means all day, start after end runs past midnight. */
        val startTime: String,
        val endTime: String,
        val idleMinutes: Int = 5,
        val priority: Int = 0,
        val items: List<MediaItem>,
    )

    @Serializable
    data class MediaItem(
        val assetId: String,
        /** "image" or "video". */
        val kind: String,
        /** Server-relative and public. */
        val url: String,
        val sha256: String,
        val sizeBytes: Long,
        /** Seconds an image shows; for videos their length, or 0 when unknown (they play to the end). */
        val durationSeconds: Double,
    )

    @Serializable
    data class Ota(
        val campaignId: String,
        val build: Release,
        /** Hotel-local "HH:MM"; equal start and end means any time. */
        val windowStart: String,
        val windowEnd: String,
        /** Picked for this TV with "Install now": ignore the window and the guest, ask on the TV if nothing is silent. */
        val immediate: Boolean = false,
    )

    @Serializable
    data class App(
        val appId: String,
        val packageName: String,
        val label: String,
        val iconUrl: String? = null,
        val showOnHome: Boolean = true,
        /** The version to install; null when the app is only shown where it is already installed. */
        val release: Release? = null,
    )

    /** An APK to install: an app release or a launcher build. */
    @Serializable
    data class Release(
        val id: String,
        val versionCode: Long,
        val versionName: String = "",
        val sha256: String,
        val sizeBytes: Long,
        /** Server-relative, needs the device's Authorization header. */
        val downloadPath: String,
    )

    @Serializable
    data class Iptv(
        val lineupId: String,
        /** Changes whenever the channel list does. */
        val version: Int,
        val channelCount: Int,
        /** When the programme guide was last imported; a change means the guide should be fetched again. */
        val guideUpdatedAt: String? = null,
    )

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
        val showRoomNumber: Boolean = false,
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
        /** Changes with each check-in; null on servers before the welcome screen. */
        val stayId: String? = null,
        /** The guest has stayed at the hotel before. */
        val returning: Boolean = false,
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
data class PairingAnnouncement(
    val hardwareId: String,
    val manufacturer: String? = null,
    val model: String? = null,
    val androidVersion: String? = null,
    val sdkInt: Int? = null,
    val launcherVersion: String? = null,
    val launcherVersionCode: Int? = null,
    val ipAddress: String? = null,
)

@Serializable
data class PairingTicketResponse(
    val pendingId: String,
    /** Also the TV's device secret once it is added. */
    val pendingSecret: String,
    /** Shown on screen so staff can find this TV in the web admin; never typed. */
    val pairingCode: String,
)

@Serializable
data class PairingStatusResponse(
    /** "pending" or "claimed". */
    val status: String,
    val pairingCode: String? = null,
    val deviceId: String? = null,
    val hotelId: String? = null,
    val hotelName: String? = null,
)

@Serializable
data class ApiErrorBody(val error: ApiError) {
    @Serializable
    data class ApiError(val code: String, val message: String)
}
