package com.hle.launcher.network

import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class ServerProbeTest {
    private lateinit var server: MockWebServer
    private val probe = ServerProbe(ApiClientFactory("test"))

    @Before
    fun setUp() {
        server = MockWebServer().apply { start() }
    }

    @After
    fun tearDown() = server.shutdown()

    @Test
    fun `reports online when health answers ok`() = runTest {
        server.enqueue(MockResponse().setBody("""{"status":"ok","uptimeSeconds":5,"startedAt":"2026-01-01T00:00:00Z","version":"0.1.0","extra":true}"""))
        val url = server.url("/").toString().trimEnd('/')
        assertEquals(ServerStatus.Online(url, "0.1.0"), probe.check(url))
        assertEquals("/api/v1/health", server.takeRequest().path)
    }

    @Test
    fun `reports offline on server errors`() = runTest {
        server.enqueue(MockResponse().setResponseCode(503))
        val url = server.url("/").toString().trimEnd('/')
        assertTrue(probe.check(url) is ServerStatus.Offline)
    }
}
