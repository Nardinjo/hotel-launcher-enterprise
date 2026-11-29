package com.hle.launcher.network

import java.nio.file.Files
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

/** The server answers 304 when a TV already has the latest settings; the stored copy is used. */
class ApiCacheTest {
    private lateinit var server: MockWebServer
    private val cacheDir = Files.createTempDirectory("api-cache").toFile()

    @Before
    fun setUp() {
        server = MockWebServer().apply { start() }
    }

    @After
    fun tearDown() {
        server.shutdown()
        cacheDir.deleteRecursively()
    }

    @Test
    fun `revalidates with the etag and uses the stored body on 304`() = runTest {
        val body = """{"lineupId":"l1","version":3,"channels":[{"id":"c1","number":1,"name":"News","streamUrl":"http://tv/1"}]}"""
        server.enqueue(MockResponse().setBody(body).setHeader("ETag", "\"v3\"").setHeader("Cache-Control", "private, no-cache"))
        server.enqueue(MockResponse().setResponseCode(304).setHeader("ETag", "\"v3\""))
        val api = ApiClientFactory("test", cacheDir).platformApi(server.url("/").toString())

        val first = api.deviceChannels("Device d:s")
        val second = api.deviceChannels("Device d:s")

        assertEquals(first, second)
        assertEquals("News", second.channels.single().name)
        assertNull(server.takeRequest().getHeader("If-None-Match"))
        assertEquals("\"v3\"", server.takeRequest().getHeader("If-None-Match"))
    }
}
