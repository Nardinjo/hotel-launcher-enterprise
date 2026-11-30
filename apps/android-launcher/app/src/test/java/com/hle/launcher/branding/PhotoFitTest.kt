package com.hle.launcher.branding

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PhotoFitTest {
    @Test
    fun `a portrait photo sits whole in the middle of a landscape screen`() {
        val box = PhotoFit.contain(1080, 1920, 1920, 1080)
        assertEquals(PhotoFit.Box(656, 0, 608, 1080), box)
    }

    @Test
    fun `a wide panorama keeps its full width with bands above and below`() {
        val box = PhotoFit.contain(4000, 1000, 1920, 1080)
        assertEquals(1920, box.width)
        assertEquals(480, box.height)
        assertEquals(300, box.top)
    }

    @Test
    fun `a small photo is scaled up to fit, never cropped`() {
        val box = PhotoFit.contain(400, 300, 1920, 1080)
        assertEquals(PhotoFit.Box(240, 0, 1440, 1080), box)
    }

    @Test
    fun `nearly the screen's shape counts as the same shape`() {
        assertTrue(PhotoFit.sameShape(1920, 1080, 1920, 1080))
        assertTrue(PhotoFit.sameShape(1920, 1100, 1920, 1080))
        assertFalse(PhotoFit.sameShape(1600, 1200, 1920, 1080))
        assertFalse(PhotoFit.sameShape(0, 1080, 1920, 1080))
    }

    @Test
    fun `the blurred fill uses the centre of the photo at the screen's shape`() {
        assertEquals(PhotoFit.Box(0, 656, 1080, 608), PhotoFit.coverCrop(1080, 1920, 1920, 1080))
    }

    @Test
    fun `4K screens compose at 1080p`() {
        assertEquals(1920 to 1080, PhotoFit.canvasSize(3840, 2160))
        assertEquals(1280 to 720, PhotoFit.canvasSize(1280, 720))
    }

    @Test
    fun `blur keeps a flat colour and softens an edge`() {
        val flat = IntArray(16) { 0xFF336699.toInt() }
        PhotoFit.blur(flat, 4, 4, radius = 1)
        assertTrue(flat.all { it == 0xFF336699.toInt() })

        val w = 9
        val edge = IntArray(w) { if (it < w / 2) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
        PhotoFit.blur(edge, w, 1, radius = 1, passes = 1)
        val middle = edge[w / 2] and 0xFF
        assertTrue("edge pixel should be grey, was $middle", middle in 1..254)
        assertEquals(0, edge[0] and 0xFF)
        assertEquals(255, edge[w - 1] and 0xFF)
    }
}
