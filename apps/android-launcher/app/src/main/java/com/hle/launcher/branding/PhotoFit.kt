package com.hle.launcher.branding

import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * How an uploaded photo is placed on a screen or card: always whole, never cropped or zoomed. Where
 * its shape differs from the screen's, the space around it is filled with a soft, darkened blur of
 * the same photo, the way a TV shows a portrait photo. Plain arithmetic, so it is unit-tested.
 */
object PhotoFit {
    /** Shapes closer than this are simply filled: a 3% trim is invisible, a 3% blurred band is not. */
    const val SAME_SHAPE_TOLERANCE = 0.03

    data class Box(val left: Int, val top: Int, val width: Int, val height: Int) {
        val right: Int get() = left + width
        val bottom: Int get() = top + height
    }

    /** True when a [srcW]×[srcH] photo fills a [dstW]×[dstH] area with no visible trimming. */
    fun sameShape(srcW: Int, srcH: Int, dstW: Int, dstH: Int, tolerance: Double = SAME_SHAPE_TOLERANCE): Boolean {
        if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return false
        val src = srcW.toDouble() / srcH
        val dst = dstW.toDouble() / dstH
        return abs(src - dst) / dst <= tolerance
    }

    /** The largest box of the photo's shape that fits inside the area, centred: the whole photo. */
    fun contain(srcW: Int, srcH: Int, dstW: Int, dstH: Int): Box {
        if (srcW <= 0 || srcH <= 0) return Box(0, 0, dstW, dstH)
        val scale = minOf(dstW.toDouble() / srcW, dstH.toDouble() / srcH)
        val w = (srcW * scale).roundToInt().coerceIn(1, dstW)
        val h = (srcH * scale).roundToInt().coerceIn(1, dstH)
        return Box((dstW - w) / 2, (dstH - h) / 2, w, h)
    }

    /** The part of the photo with the area's shape, centred: what fills the area behind it. */
    fun coverCrop(srcW: Int, srcH: Int, dstW: Int, dstH: Int): Box {
        if (dstW <= 0 || dstH <= 0) return Box(0, 0, srcW, srcH)
        val scale = maxOf(dstW.toDouble() / srcW, dstH.toDouble() / srcH)
        val w = (dstW / scale).roundToInt().coerceIn(1, srcW)
        val h = (dstH / scale).roundToInt().coerceIn(1, srcH)
        return Box((srcW - w) / 2, (srcH - h) / 2, w, h)
    }

    /**
     * Size to compose at: the screen's shape, but no wider than [maxWidth] so a 4K TV does not need
     * a 16 MB picture. The image view scales it up, and the blur hides any softness.
     */
    fun canvasSize(dstW: Int, dstH: Int, maxWidth: Int = MAX_CANVAS_WIDTH): Pair<Int, Int> {
        if (dstW <= maxWidth) return dstW to dstH
        return maxWidth to (dstH.toLong() * maxWidth / dstW).toInt().coerceAtLeast(1)
    }

    /**
     * Box blur of ARGB pixels in place, [passes] times; three passes look like a Gaussian blur.
     * Runs on a thumbnail of a few thousand pixels, so speed does not matter.
     */
    fun blur(pixels: IntArray, width: Int, height: Int, radius: Int, passes: Int = 3) {
        if (radius < 1 || width < 1 || height < 1) return
        require(pixels.size >= width * height) { "pixels too short" }
        val tmp = IntArray(width * height)
        repeat(passes) {
            pass(pixels, tmp, width, height, radius, horizontal = true)
            pass(tmp, pixels, width, height, radius, horizontal = false)
        }
    }

    private fun pass(src: IntArray, dst: IntArray, width: Int, height: Int, radius: Int, horizontal: Boolean) {
        val lines = if (horizontal) height else width
        val length = if (horizontal) width else height
        val window = radius * 2 + 1
        for (line in 0 until lines) {
            val at = { i: Int -> if (horizontal) line * width + i.coerceIn(0, length - 1) else i.coerceIn(0, length - 1) * width + line }
            var a = 0
            var r = 0
            var g = 0
            var b = 0
            for (i in -radius..radius) {
                val p = src[at(i)]
                a += p ushr 24
                r += (p shr 16) and 0xFF
                g += (p shr 8) and 0xFF
                b += p and 0xFF
            }
            for (i in 0 until length) {
                dst[at(i)] = ((a / window) shl 24) or ((r / window) shl 16) or ((g / window) shl 8) or (b / window)
                val out = src[at(i - radius)]
                val inn = src[at(i + radius + 1)]
                a += (inn ushr 24) - (out ushr 24)
                r += ((inn shr 16) and 0xFF) - ((out shr 16) and 0xFF)
                g += ((inn shr 8) and 0xFF) - ((out shr 8) and 0xFF)
                b += (inn and 0xFF) - (out and 0xFF)
            }
        }
    }

    /** Widest picture composed; 1080p is sharp on any hotel TV at viewing distance. */
    const val MAX_CANVAS_WIDTH = 1920

    /** The blurred fill is made from a thumbnail this many times smaller than the area. */
    const val BACKDROP_DIVISOR = 16

    /** Blur radius on that thumbnail, in its pixels. */
    const val BACKDROP_RADIUS = 3

    /** How much of the blurred fill's brightness is kept, so the photo itself stands out (0–255). */
    const val BACKDROP_BRIGHTNESS = 150
}
