package com.hle.launcher.enrollment

import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.RegistrationRequest
import com.hle.launcher.security.SecretProtector
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

private class FakeConfigDao : ConfigDao {
    val entries = MutableStateFlow<Map<String, String>>(emptyMap())
    override fun observe(key: String): Flow<String?> = entries.map { it[key] }
    override suspend fun get(key: String): String? = entries.value[key]
    override suspend fun put(entry: ConfigEntry) { entries.value = entries.value + (entry.key to entry.value) }
    override suspend fun delete(key: String) { entries.value = entries.value - key }
}

/** Reversible stand-in for the Keystore, which is not available on the JVM. */
private class ReversingProtector : SecretProtector {
    override fun encrypt(plain: String) = "enc:" + plain.reversed()
    override fun decrypt(stored: String) = stored.removePrefix("enc:").reversed().takeIf { stored.startsWith("enc:") }
}

class EnrollmentRepositoryTest {
    private lateinit var server: MockWebServer
    private val dao = FakeConfigDao()
    private val store = CredentialStore(dao, ReversingProtector())
    private val factory = ApiClientFactory("test")
    private lateinit var url: String
    private lateinit var repo: EnrollmentRepository

    @Before
    fun setUp() {
        server = MockWebServer().apply { start() }
        url = server.url("/").toString().trimEnd('/')
        repo = EnrollmentRepository(factory, { url }, store) { code ->
            RegistrationRequest(enrollmentCode = code, hardwareId = "android-0123456789abcdef", manufacturer = "Acme", model = "TV1", sdkInt = 33)
        }
    }

    @After
    fun tearDown() = server.shutdown()

    @Test
    fun `stores encrypted credentials after a successful enrollment`() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(201)
                .setBody("""{"deviceId":"d-1","deviceSecret":"s3cret","hotelId":"h-1","hotelName":"Harbour View"}"""),
        )
        assertEquals(EnrollmentResult.Enrolled("Harbour View"), repo.enroll("n0hxx ahsg3"))

        val request = server.takeRequest()
        assertEquals("/api/v1/devices/register", request.path)
        val body = Json.parseToJsonElement(request.body.readUtf8()).jsonObject
        assertEquals("N0HXX-AHSG3", body["enrollmentCode"]!!.jsonPrimitive.content)
        assertFalse("null fields are omitted", body.containsKey("androidVersion"))

        assertEquals(DeviceCredentials(url, "d-1", "s3cret", "h-1", "Harbour View"), store.current())
        assertFalse("secret is not stored in clear text", dao.entries.value.values.single().contains("s3cret"))
    }

    @Test
    fun `reports the server's reason when a code is refused`() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(401)
                .setBody("""{"error":{"code":"INVALID_ENROLLMENT_CODE","message":"Enrollment code is invalid or expired"}}"""),
        )
        assertEquals(EnrollmentResult.Rejected("Enrollment code is invalid or expired"), repo.enroll("N0HXX-AHSG3"))
        assertNull(store.current())
    }

    @Test
    fun `rejects malformed codes without calling the server`() = runTest {
        assertEquals(EnrollmentResult.InvalidCode, repo.enroll("123"))
        assertEquals(0, server.requestCount)
    }

    @Test
    fun `forgets credentials when the server address changes`() = runTest {
        store.save(DeviceCredentials(url, "d-1", "s", "h-1", "Harbour View"))
        store.clearIfServerChanged(url)
        assertEquals("d-1", store.current()?.deviceId)
        store.clearIfServerChanged("https://other.example")
        assertNull(store.current())
    }
}
