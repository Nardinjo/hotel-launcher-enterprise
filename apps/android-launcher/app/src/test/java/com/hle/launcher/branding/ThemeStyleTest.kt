package com.hle.launcher.branding

import com.hle.launcher.network.DeviceConfig
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ThemeStyleTest {
    private val json = Json { ignoreUnknownKeys = true }

    // `branding` as GET /api/v1/device/config sends it.
    private val branding = json.decodeFromString(
        DeviceConfig.Branding.serializer(),
        """
        {"themeId":"t1","version":3,"backgroundColor":"#0B2540","textColor":"#FAFAFA","accentColor":"#E0A030",
         "overlayPercent":40,"font":"serif","layout":"center","clockFormat":"12h","showClock":false,
         "showRoomNumber":true,"showWifi":false,"showCheckout":true,
         "wallpaperUrls":["/media/themes/t1/wallpaper-0123456789abcdef.jpg","https://cdn.example/x.jpg"],
         "slideshowSeconds":2,"future":true}
        """,
    )

    @Test
    fun resolvesThemeSettings() {
        val s = ThemeStyle.from(branding, "https://tv.hotel.example/")
        assertEquals(0xFF0B2540.toInt(), s.backgroundColor)
        assertEquals(0xFFFAFAFA.toInt(), s.textColor)
        assertEquals(0xB8FAFAFA.toInt(), s.secondaryTextColor)
        assertEquals(0xFFE0A030.toInt(), s.accentColor)
        assertEquals(102, s.overlayAlpha)
        assertEquals("serif", s.fontFamily)
        assertTrue(s.centered)
        assertFalse(s.photoTiles)
        assertFalse(s.use24Hour)
        assertFalse(s.showClock)
        assertFalse(s.showWifi)
        assertEquals(listOf("https://tv.hotel.example/media/themes/t1/wallpaper-0123456789abcdef.jpg", "https://cdn.example/x.jpg"), s.wallpaperUrls)
        // Slides change no faster than every 5 seconds.
        assertEquals(5_000L, s.slideshowMillis)
    }

    @Test
    fun fallsBackToBuiltInLook() {
        val s = ThemeStyle.from(null, "https://tv.hotel.example")
        assertNull(s.accentColor)
        assertEquals("sans-serif", s.fontFamily)
        assertTrue(s.use24Hour)
        assertTrue(s.wallpaperUrls.isEmpty())
        val broken = ThemeStyle.from(DeviceConfig.Branding(backgroundColor = "blue", overlayPercent = 300, slideshowSeconds = 0, font = "comic"), "")
        assertEquals(ThemeStyle.DEFAULT.backgroundColor, broken.backgroundColor)
        assertEquals(204, broken.overlayAlpha)
        assertEquals(0L, broken.slideshowMillis)
        assertEquals("sans-serif", broken.fontFamily)
    }

    @Test
    fun mediaCacheOnlyAcceptsPlainFileNames() {
        assertEquals("wallpaper-ab.jpg", MediaCache.nameOf("https://h/media/themes/t/wallpaper-ab.jpg?x=1"))
        assertNull(MediaCache.nameOf("https://h/media/.."))
        assertNull(MediaCache.nameOf("https://h/media/a b.jpg"))
        assertNull(MediaCache.nameOf("https://h/"))
    }

    @Test
    fun choosesPhotoTilesForTheMenu() {
        val s = ThemeStyle.from(branding.copy(layout = "photo_tiles"), "https://tv.hotel.example")
        assertTrue(s.photoTiles)
        assertFalse(s.centered)
        assertFalse(ThemeStyle.DEFAULT.photoTiles)
        assertFalse(s.fullPhoto)
    }

    @Test
    fun choosesTheFullPhotoLayout() {
        val s = ThemeStyle.from(branding.copy(layout = "full_photo"), "https://tv.hotel.example")
        assertTrue(s.fullPhoto)
        assertFalse(s.photoTiles)
        assertFalse(s.centered)
        assertFalse(ThemeStyle.DEFAULT.fullPhoto)
    }
}
