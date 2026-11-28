package com.hle.launcher.assist

import android.os.Build
import android.os.Process
import com.hle.launcher.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Reads the launcher's own recent log lines; apps can only read their own process's log. */
class LogCollector {
    suspend fun collect(): String = withContext(Dispatchers.IO) {
        val header = "Hotel Launcher ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) · ${Build.MANUFACTURER} ${Build.MODEL} · Android ${Build.VERSION.RELEASE}\n\n"
        val process = ProcessBuilder("logcat", "-d", "-v", "threadtime", "-t", AssistPlan.LOG_LINES.toString(), "--pid", Process.myPid().toString())
            .redirectErrorStream(true)
            .start()
        val text = process.inputStream.bufferedReader().use { it.readText() }
        // logcat -d exits once it has printed the buffer, which readText waited for.
        process.waitFor()
        AssistPlan.keepNewest(header + text)
    }
}
