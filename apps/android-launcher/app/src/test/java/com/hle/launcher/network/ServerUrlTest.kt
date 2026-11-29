package com.hle.launcher.network

import com.hle.launcher.settings.ServerUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerUrlTest {
    @Test
    fun `adds https to bare hosts and strips trailing slashes`() {
        assertEquals("https://tv.hotel.example", ServerUrl.normalize("tv.hotel.example/"))
    }

    @Test
    fun `keeps explicit scheme, port and path`() {
        assertEquals("http://192.168.1.10:4000", ServerUrl.normalize(" http://192.168.1.10:4000 "))
        assertEquals("https://example.com/hle", ServerUrl.normalize("HTTPS://Example.com/hle/"))
    }

    @Test
    fun `rejects other schemes, credentials and junk`() {
        assertNull(ServerUrl.normalize("ftp://example.com"))
        assertNull(ServerUrl.normalize("https://user:pw@example.com"))
        assertNull(ServerUrl.normalize("https://example.com/?x=1"))
        assertNull(ServerUrl.normalize("not a url"))
        assertNull(ServerUrl.normalize(""))
    }
}
