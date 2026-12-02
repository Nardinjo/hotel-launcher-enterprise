package com.hle.launcher.enrollment

import com.hle.launcher.database.ConfigDao
import com.hle.launcher.database.ConfigEntry
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.PairingAnnouncement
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
import org.junit.Assert.assertTrue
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

class PairingRepositoryTest {
    private lateinit var server: MockWebServer
    private val dao = FakeConfigDao()
    private val store = CredentialStore(dao, ReversingProtector())
    private val tickets = PairingTicketStore(dao, ReversingProtector())
    private val factory = ApiClientFactory("test")
    private lateinit var url: String
    private lateinit var repo: PairingRepository

    @Before
    fun setUp() {
        server = MockWebServer().apply { start() }
        url = server.url("/").toString().trimEnd('/')
        repo = PairingRepository(factory, MutableStateFlow(url), store, tickets, {
            PairingAnnouncement(hardwareId = "android-0123456789abcdef", manufacturer = "Acme", model = "TV1", sdkInt = 33, ipAddress = "192.168.1.40")
        })
    }

    @After
    fun tearDown() = server.shutdown()

    private fun announced() = MockResponse().setResponseCode(201)
        .setBody("""{"pendingId":"p-1","pendingSecret":"s3cret","pairingCode":"K7Q-2MX"}""")

    @Test
    fun `announces itself without a code and keeps the ticket for the next poll`() = runTest {
        server.enqueue(announced())
        assertEquals(PairingStep.Waiting("K7Q-2MX"), repo.step(url))

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/v1/device/pairing", request.path)
        val body = Json.parseToJsonElement(request.body.readUtf8()).jsonObject
        assertEquals("android-0123456789abcdef", body["hardwareId"]?.jsonPrimitive?.content)
        assertEquals("192.168.1.40", body["ipAddress"]?.jsonPrimitive?.content)
        assertFalse(body.containsKey("enrollmentCode"))

        assertEquals(PairingTicket(url, "p-1", "s3cret", "K7Q-2MX"), tickets.current())
        assertFalse(dao.entries.value["pairing.ticket"]!!.contains("s3cret")) // encrypted at rest
        assertNull(store.current())
    }

    @Test
    fun `polls while waiting, then stores the announced secret as its device credentials once added`() = runTest {
        server.enqueue(announced())
        server.enqueue(MockResponse().setBody("""{"status":"pending","pairingCode":"K7Q-2MX"}"""))
        server.enqueue(MockResponse().setBody("""{"status":"claimed","deviceId":"d-1","hotelId":"h-1","hotelName":"Harbour View"}"""))

        repo.step(url)
        assertEquals(PairingStep.Waiting("K7Q-2MX"), repo.step(url))
        assertEquals(PairingStep.Added("Harbour View"), repo.step(url))

        server.takeRequest()
        val poll = server.takeRequest()
        assertEquals("GET", poll.method)
        assertEquals("Pending p-1:s3cret", poll.getHeader("Authorization"))
        // Its current address, in case the router gave it a new one since it announced itself.
        assertEquals("/api/v1/device/pairing?ipAddress=192.168.1.40", poll.path)
        assertEquals(DeviceCredentials(url, "d-1", "s3cret", "h-1", "Harbour View"), store.current())
        assertNull(tickets.current())
    }

    @Test
    fun `announces again when the server forgot the request`() = runTest {
        server.enqueue(announced())
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":{"code":"PAIRING_UNKNOWN","message":"gone"}}"""))
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"pendingId":"p-2","pendingSecret":"other","pairingCode":"ABC-234"}"""))

        repo.step(url)
        assertEquals(PairingStep.Forgotten, repo.step(url))
        assertNull(tickets.current())
        assertEquals(PairingStep.Waiting("ABC-234"), repo.step(url))
        assertEquals("p-2", tickets.current()?.pendingId)
    }

    @Test
    fun `keeps its ticket through server errors`() = runTest {
        server.enqueue(announced())
        server.enqueue(MockResponse().setResponseCode(503))
        repo.step(url)
        assertTrue(repo.step(url) is PairingStep.Failed)
        assertEquals("p-1", tickets.current()?.pendingId)
    }

    @Test
    fun `a ticket from another server is not used`() = runTest {
        tickets.save(PairingTicket("https://old.example", "p-old", "x", "OLD-000"))
        server.enqueue(announced())
        assertEquals(PairingStep.Waiting("K7Q-2MX"), repo.step(url))
        assertEquals("POST", server.takeRequest().method)
    }
}
