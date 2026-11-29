package com.hle.launcher.assist

import android.app.Activity
import android.content.Context
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import com.hle.launcher.R

/** The "hotel staff is helping with this TV" notice guests see for the whole session. */
object AssistNotice {
    private const val TAG = "hle-assist-notice"

    fun create(context: Context, text: String): TextView = TextView(context).apply {
        tag = TAG
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        isFocusable = false
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        setTextColor(ContextCompat.getColor(context, R.color.text_primary))
        setBackgroundResource(R.drawable.assist_notice_background)
        val padH = dp(context, 20)
        val padV = dp(context, 10)
        setPadding(padH, padV, padH, padV)
        bind(this, text)
    }

    fun bind(view: View, text: String) {
        (view as? TextView)?.text = text
    }

    /** Adds the notice to one of the launcher's own screens, when the accessibility overlay is unavailable. */
    fun attach(activity: Activity, text: String) {
        val root = activity.window?.decorView as? ViewGroup ?: return
        val existing = root.findViewWithTag<View>(TAG)
        if (existing != null) {
            bind(existing, text)
            return
        }
        val margin = dp(activity, 24)
        val params = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END)
            .apply { setMargins(margin, margin, margin, margin) }
        root.addView(create(activity, text), params)
    }

    fun detach(activity: Activity) {
        val root = activity.window?.decorView as? ViewGroup ?: return
        root.findViewWithTag<View>(TAG)?.let(root::removeView)
    }

    private fun dp(context: Context, value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), context.resources.displayMetrics).toInt()
}
