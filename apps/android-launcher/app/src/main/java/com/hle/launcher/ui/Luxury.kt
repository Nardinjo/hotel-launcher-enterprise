package com.hle.launcher.ui

import android.content.Context
import android.graphics.Typeface
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import com.hle.launcher.R

/**
 * The guest screens' type: Cormorant Garamond for names, greetings and the clock, and Jost for
 * everything else. Both are bundled (SIL Open Font License, see docs/licenses), so every TV shows
 * the same letters; characters they lack (Arabic, Chinese…) come from the TV's own fonts.
 * Set in code because TextClock and Android 7 ignore font resources in layouts.
 */
object Luxury {
    private var cache: Map<Int, Typeface?> = emptyMap()

    private fun font(context: Context, id: Int): Typeface? = synchronized(this) {
        cache[id] ?: runCatching { ResourcesCompat.getFont(context, id) }.getOrNull().also { cache = cache + (id to it) }
    }

    fun display(context: Context): Typeface = font(context, R.font.cormorant_medium) ?: Typeface.SERIF
    fun light(context: Context): Typeface = font(context, R.font.jost_light) ?: Typeface.create("sans-serif-light", Typeface.NORMAL)
    fun regular(context: Context): Typeface = font(context, R.font.jost_regular) ?: Typeface.SANS_SERIF
    fun medium(context: Context): Typeface = font(context, R.font.jost_medium) ?: Typeface.create("sans-serif-medium", Typeface.NORMAL)

    fun display(vararg views: TextView) = views.forEach { it.typeface = display(it.context) }
    fun light(vararg views: TextView) = views.forEach { it.typeface = light(it.context) }
    fun regular(vararg views: TextView) = views.forEach { it.typeface = regular(it.context) }
    fun medium(vararg views: TextView) = views.forEach { it.typeface = medium(it.context) }
}
