package com.hle.launcher.assist

import android.app.Activity
import android.app.Application
import android.os.Bundle
import java.lang.ref.WeakReference
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Knows which of the launcher's own screens is in front, so assistance can show and drive it. */
class ActivityTracker : Application.ActivityLifecycleCallbacks {
    @Volatile
    private var resumed = WeakReference<Activity>(null)
    private val _front = MutableStateFlow<WeakReference<Activity>>(resumed)

    /** Emits whenever a launcher screen comes to the front or leaves it. */
    val changes: StateFlow<WeakReference<Activity>> = _front.asStateFlow()

    /** The launcher screen in front, or null when another app is in front. */
    val front: Activity? get() = resumed.get()?.takeUnless { it.isFinishing || it.isDestroyed }

    override fun onActivityResumed(activity: Activity) {
        resumed = WeakReference(activity)
        _front.value = resumed
    }

    override fun onActivityPaused(activity: Activity) {
        if (resumed.get() === activity) {
            resumed = WeakReference(null)
            _front.value = resumed
        }
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityStarted(activity: Activity) = Unit
    override fun onActivityStopped(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
    override fun onActivityDestroyed(activity: Activity) = Unit
}
