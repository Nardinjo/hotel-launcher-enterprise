package com.hle.launcher.ui

import android.app.Activity
import android.view.View
import android.view.animation.DecelerateInterpolator
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Uses the whole screen: no status or navigation bar, so photos reach every edge. Some TVs show
 * the bars over apps unless asked not to.
 */
fun Activity.goFullScreen() {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowInsetsControllerCompat(window, window.decorView).apply {
        hide(WindowInsetsCompat.Type.systemBars())
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }
}

/** Slides views up into place one after another, as each screen opens. */
fun revealInOrder(views: List<View>, startDelay: Long = 120L, step: Long = 70L) {
    val ease = DecelerateInterpolator(2f)
    views.forEachIndexed { i, v ->
        v.alpha = 0f
        v.translationY = 24f * v.resources.displayMetrics.density
        v.animate().alpha(1f).translationY(0f).setStartDelay(startDelay + i * step).setDuration(520L).setInterpolator(ease).start()
    }
}

/** Grows a card a little while it has the focus, so guests always see where they are. */
fun View.focusGrow(scale: Float = 1.08f, onFocus: ((Boolean) -> Unit)? = null) {
    val ease = DecelerateInterpolator(2f)
    setOnFocusChangeListener { v, focused ->
        val s = if (focused) scale else 1f
        v.animate().scaleX(s).scaleY(s).translationZ(if (focused) 12f * v.resources.displayMetrics.density else 0f).setDuration(180L).setInterpolator(ease).start()
        onFocus?.invoke(focused)
    }
}
