package com.hle.launcher.network

import java.io.File
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import okhttp3.Cache
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/**
 * Builds Retrofit clients for a given server base URL, sharing one connection pool.
 *
 * API calls go through a small HTTP cache in [cacheDir]: the server marks settings, channels and
 * the guide as revalidatable (ETag, no-cache), so a re-fetch after a change notice that did not
 * concern this TV comes back as 304 with no body, and OkHttp hands Retrofit the stored copy.
 */
class ApiClientFactory(userAgent: String, cacheDir: File? = null) {
    val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .addInterceptor { chain ->
            chain.proceed(chain.request().newBuilder().header("User-Agent", userAgent).build())
        }
        .build()

    private val apiHttp: OkHttpClient =
        if (cacheDir == null) http else http.newBuilder().cache(Cache(File(cacheDir, "api-http"), API_CACHE_BYTES)).build()

    private val cache = mutableMapOf<String, PlatformApi>()

    @Synchronized
    fun platformApi(baseUrl: String): PlatformApi = cache.getOrPut(baseUrl) {
        Retrofit.Builder()
            .baseUrl(if (baseUrl.endsWith('/')) baseUrl else "$baseUrl/")
            .client(apiHttp)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(PlatformApi::class.java)
    }
}

private const val API_CACHE_BYTES = 8L * 1024 * 1024
