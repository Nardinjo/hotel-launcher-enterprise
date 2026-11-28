package com.hle.launcher.enrollment

import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.ApiErrors
import com.hle.launcher.network.RegistrationRequest
import java.io.IOException
import kotlinx.coroutines.CancellationException
import retrofit2.HttpException

sealed interface EnrollmentResult {
    data class Enrolled(val hotelName: String) : EnrollmentResult
    data object NoServer : EnrollmentResult
    data object InvalidCode : EnrollmentResult

    /** The server refused the code (unknown, expired, revoked or used up); message is the server's. */
    data class Rejected(val message: String) : EnrollmentResult
    data class NetworkError(val message: String) : EnrollmentResult
}

/** Exchanges an enrollment code for device credentials and stores them. */
class EnrollmentRepository(
    private val factory: ApiClientFactory,
    private val serverUrl: suspend () -> String?,
    private val store: CredentialStore,
    private val registration: suspend (code: String) -> RegistrationRequest,
) {
    suspend fun enroll(code: String): EnrollmentResult {
        val url = serverUrl() ?: return EnrollmentResult.NoServer
        if (!EnrollmentCode.isValid(code)) return EnrollmentResult.InvalidCode
        return try {
            val response = factory.platformApi(url).register(registration(EnrollmentCode.format(code)))
            store.save(DeviceCredentials(url, response.deviceId, response.deviceSecret, response.hotelId, response.hotelName))
            EnrollmentResult.Enrolled(response.hotelName)
        } catch (e: CancellationException) {
            throw e
        } catch (e: HttpException) {
            EnrollmentResult.Rejected(ApiErrors.parse(e, factory.json)?.message ?: "HTTP ${e.code()}")
        } catch (e: IOException) {
            EnrollmentResult.NetworkError(e.message ?: e.javaClass.simpleName)
        } catch (e: kotlinx.serialization.SerializationException) {
            EnrollmentResult.NetworkError("Unexpected server response")
        }
    }
}
