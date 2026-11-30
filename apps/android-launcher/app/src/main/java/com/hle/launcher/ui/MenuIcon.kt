package com.hle.launcher.ui

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable

/**
 * Thin line icons for the guest menu, drawn in code on a 24-unit grid so they stay sharp at any
 * size and take the theme's text colour.
 */
class MenuIcon(private val glyph: Glyph, color: Int) : Drawable() {
    enum class Glyph { TV, HOTEL, WEATHER, RECEPTION, INFO, CLOCK, MENU, ALARM, SPA, PLACE, STAR, MESSAGE, APPS, WIFI, GLOBE, CAST }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        this.color = color
    }
    private val path = Path()
    private val oval = RectF()

    fun setColor(color: Int) {
        paint.color = color
        invalidateSelf()
    }

    override fun draw(canvas: Canvas) {
        val b = bounds
        val size = minOf(b.width(), b.height()).toFloat()
        if (size <= 0f) return
        canvas.save()
        canvas.translate(b.left + (b.width() - size) / 2f, b.top + (b.height() - size) / 2f)
        canvas.scale(size / 24f, size / 24f)
        paint.strokeWidth = 1.5f
        path.reset()
        when (glyph) {
            Glyph.TV -> {
                rect(canvas, 2.5f, 4.5f, 21.5f, 16.5f, 2f)
                line(canvas, 8f, 20f, 16f, 20f)
                line(canvas, 12f, 16.5f, 12f, 20f)
            }
            Glyph.HOTEL -> {
                rect(canvas, 5f, 3f, 19f, 21f, 1f)
                for (y in listOf(7f, 11f, 15f)) {
                    line(canvas, 9f, y, 9.01f, y)
                    line(canvas, 15f, y, 15.01f, y)
                }
                rect(canvas, 10f, 17f, 14f, 21f, 0.5f)
            }
            Glyph.WEATHER -> {
                circle(canvas, 9f, 9f, 3.5f)
                for ((dx, dy) in listOf(0f to -1f, 0f to 1f, -1f to 0f, 1f to 0f, -0.7f to -0.7f, 0.7f to -0.7f, -0.7f to 0.7f)) {
                    line(canvas, 9f + dx * 5.2f, 9f + dy * 5.2f, 9f + dx * 6.6f, 9f + dy * 6.6f)
                }
                path.moveTo(9f, 20f)
                path.lineTo(18f, 20f)
                path.cubicTo(22f, 20f, 22f, 14f, 18f, 14f)
                path.cubicTo(17f, 11f, 12.5f, 11f, 11.5f, 14.2f)
                path.cubicTo(8f, 14f, 7f, 20f, 9f, 20f)
                canvas.drawPath(path, paint)
            }
            Glyph.RECEPTION -> {
                path.moveTo(4f, 17f)
                path.cubicTo(4f, 11f, 7.5f, 8f, 12f, 8f)
                path.cubicTo(16.5f, 8f, 20f, 11f, 20f, 17f)
                path.close()
                canvas.drawPath(path, paint)
                line(canvas, 2.5f, 20f, 21.5f, 20f)
                line(canvas, 12f, 5f, 12f, 8f)
                line(canvas, 10.5f, 5f, 13.5f, 5f)
            }
            Glyph.INFO -> {
                circle(canvas, 12f, 12f, 9f)
                line(canvas, 12f, 11f, 12f, 16.5f)
                line(canvas, 12f, 7.8f, 12.01f, 7.8f)
            }
            Glyph.CLOCK -> {
                circle(canvas, 12f, 12f, 9f)
                line(canvas, 12f, 7f, 12f, 12f)
                line(canvas, 12f, 12f, 15.5f, 14f)
            }
            Glyph.MENU -> {
                // Fork and knife.
                line(canvas, 7f, 3f, 7f, 21f)
                line(canvas, 4.5f, 3f, 4.5f, 8f)
                line(canvas, 9.5f, 3f, 9.5f, 8f)
                path.moveTo(4.5f, 8f)
                path.cubicTo(4.5f, 10f, 9.5f, 10f, 9.5f, 8f)
                canvas.drawPath(path, paint)
                path.reset()
                path.moveTo(17f, 21f)
                path.lineTo(17f, 3f)
                path.cubicTo(14.5f, 4f, 14f, 9f, 14f, 13f)
                path.lineTo(17f, 13f)
                canvas.drawPath(path, paint)
            }
            Glyph.ALARM -> {
                circle(canvas, 12f, 13f, 7.5f)
                line(canvas, 12f, 9.5f, 12f, 13f)
                line(canvas, 12f, 13f, 14.5f, 14.5f)
                line(canvas, 3f, 6f, 6f, 3.2f)
                line(canvas, 21f, 6f, 18f, 3.2f)
                line(canvas, 7f, 19.5f, 5.5f, 21.5f)
                line(canvas, 17f, 19.5f, 18.5f, 21.5f)
            }
            Glyph.SPA -> {
                path.moveTo(12f, 20f)
                path.cubicTo(6f, 16f, 6f, 9f, 12f, 4f)
                path.cubicTo(18f, 9f, 18f, 16f, 12f, 20f)
                canvas.drawPath(path, paint)
                path.reset()
                path.moveTo(12f, 20f)
                path.cubicTo(6f, 20f, 3f, 16f, 3f, 11f)
                path.cubicTo(5.5f, 11f, 8f, 12f, 9.2f, 13.5f)
                path.moveTo(12f, 20f)
                path.cubicTo(18f, 20f, 21f, 16f, 21f, 11f)
                path.cubicTo(18.5f, 11f, 16f, 12f, 14.8f, 13.5f)
                canvas.drawPath(path, paint)
            }
            Glyph.PLACE -> {
                path.moveTo(12f, 21f)
                path.cubicTo(12f, 21f, 5f, 14.5f, 5f, 9.5f)
                path.cubicTo(5f, 5.5f, 8.2f, 3f, 12f, 3f)
                path.cubicTo(15.8f, 3f, 19f, 5.5f, 19f, 9.5f)
                path.cubicTo(19f, 14.5f, 12f, 21f, 12f, 21f)
                canvas.drawPath(path, paint)
                circle(canvas, 12f, 9.5f, 2.5f)
            }
            Glyph.STAR -> {
                for (i in 0 until 10) {
                    val r = if (i % 2 == 0) 9.5f else 4f
                    val a = Math.toRadians((-90 + i * 36).toDouble())
                    val x = 12f + r * Math.cos(a).toFloat()
                    val y = 12.5f + r * Math.sin(a).toFloat()
                    if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
                }
                path.close()
                canvas.drawPath(path, paint)
            }
            Glyph.MESSAGE -> {
                rect(canvas, 3f, 5f, 21f, 19f, 2f)
                path.moveTo(3.5f, 6.5f)
                path.lineTo(12f, 13f)
                path.lineTo(20.5f, 6.5f)
                canvas.drawPath(path, paint)
            }
            Glyph.APPS -> {
                for (x in listOf(4f, 13.5f)) for (y in listOf(4f, 13.5f)) rect(canvas, x, y, x + 6.5f, y + 6.5f, 1.5f)
            }
            Glyph.WIFI -> {
                arc(canvas, 12f, 19f, 15f)
                arc(canvas, 12f, 19f, 10f)
                arc(canvas, 12f, 19f, 5f)
                line(canvas, 12f, 19f, 12.01f, 19f)
            }
            Glyph.CAST -> {
                // A screen with signal waves from its lower-left corner.
                path.moveTo(3f, 8f)
                path.lineTo(3f, 6f)
                path.cubicTo(3f, 4.9f, 3.9f, 4f, 5f, 4f)
                path.lineTo(19f, 4f)
                path.cubicTo(20.1f, 4f, 21f, 4.9f, 21f, 6f)
                path.lineTo(21f, 18f)
                path.cubicTo(21f, 19.1f, 20.1f, 20f, 19f, 20f)
                path.lineTo(14f, 20f)
                canvas.drawPath(path, paint)
                for (r in listOf(4f, 8f)) {
                    oval.set(3f - r, 20f - r, 3f + r, 20f + r)
                    canvas.drawArc(oval, 270f, 90f, false, paint)
                }
                line(canvas, 3f, 20f, 3.01f, 20f)
            }
            Glyph.GLOBE -> {
                circle(canvas, 12f, 12f, 9f)
                oval.set(8f, 3f, 16f, 21f)
                canvas.drawOval(oval, paint)
                line(canvas, 3f, 12f, 21f, 12f)
            }
        }
        canvas.restore()
    }

    private fun line(canvas: Canvas, x1: Float, y1: Float, x2: Float, y2: Float) = canvas.drawLine(x1, y1, x2, y2, paint)

    private fun circle(canvas: Canvas, cx: Float, cy: Float, r: Float) = canvas.drawCircle(cx, cy, r, paint)

    private fun rect(canvas: Canvas, l: Float, t: Float, r: Float, b: Float, radius: Float) {
        oval.set(l, t, r, b)
        canvas.drawRoundRect(oval, radius, radius, paint)
    }

    /** The upper part of a circle, as in a Wi-Fi signal. */
    private fun arc(canvas: Canvas, cx: Float, cy: Float, r: Float) {
        oval.set(cx - r, cy - r, cx + r, cy + r)
        canvas.drawArc(oval, 225f, 90f, false, paint)
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
        invalidateSelf()
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        paint.colorFilter = colorFilter
        invalidateSelf()
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
