package com.hle.launcher.streaming

import android.content.Context
import android.content.Intent

/** Apps on the TV that Android can open from a launcher, TV apps first. */
object InstalledApps {
    fun list(context: Context): List<InstalledApp> {
        val pm = context.packageManager
        val found = LinkedHashMap<String, InstalledApp>()
        for (category in listOf(Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER)) {
            @Suppress("DEPRECATION")
            val activities = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(category), 0)
            for (info in activities) {
                val pkg = info.activityInfo?.packageName ?: continue
                if (pkg !in found) found[pkg] = InstalledApp(pkg, info.loadLabel(pm).toString())
            }
        }
        return found.values.toList()
    }
}
