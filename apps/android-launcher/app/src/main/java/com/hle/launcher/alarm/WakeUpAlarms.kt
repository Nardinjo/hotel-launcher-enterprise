package com.hle.launcher.alarm

import android.app.AlarmManager
import android.app.Application
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.AlarmRang
import com.hle.launcher.network.AlarmRequest
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.DeviceConfig
import java.io.IOException
import java.util.TimeZone
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import retrofit2.HttpException

/**
 * The room's wake-up alarm on this TV. The server keeps one alarm per room (set by the guest here
 * or by reception in the web admin); this arms it with Android's alarm clock so it rings even in
 * standby and after a restart, and tells the server once it rang.
 */
class WakeUpAlarms(
    private val app: Application,
    private val scope: CoroutineScope,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    private val config: Flow<DeviceConfig?>,
) {
    private val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val alarmManager = app.getSystemService(AlarmManager::class.java)

    /** What decides the next ring. */
    private data class Armed(val alarm: DeviceConfig.WakeUpAlarm?, val settings: DeviceConfig.Welcome.Alarm?, val timeZone: String)

    @Volatile
    private var latest = Armed(null, null, TimeZone.getDefault().id)

    fun start() {
        scope.launch {
            config.map { Armed(it?.wakeUpAlarm, it?.welcome?.alarm, it?.hotel?.timezone ?: TimeZone.getDefault().id) }
                .distinctUntilChanged()
                .collect {
                    latest = it
                    rearm()
                }
        }
    }

    /** Arms the next ring, or cancels it when there is none. */
    fun rearm() {
        val state = latest
        val alarm = state.alarm
        val ring = if (alarm == null || state.settings == null) null
        else AlarmPlan.nextRing(alarm, state.timeZone, System.currentTimeMillis(), prefs.getString(KEY_RUNG, null))
        if (alarm == null || ring == null) {
            alarmManager?.cancel(ringIntent(REQUEST_RING, null, null))
            return
        }
        arm(REQUEST_RING, ring.atMillis, alarm.id, ring.date)
    }

    /** Rings again in a few minutes. */
    fun snooze(alarmId: String, date: String, minutes: Int) {
        arm(REQUEST_SNOOZE, System.currentTimeMillis() + minutes.coerceIn(1, 60) * 60_000L, alarmId, date)
    }

    /**
     * The alarm started ringing: it will not ring again for this date on this TV, and the server
     * moves a daily alarm to the next day (or ends a one-time alarm) for the whole room.
     */
    fun ringing(alarmId: String, date: String) {
        prefs.edit().putString(KEY_RUNG, AlarmPlan.ringKey(alarmId, date)).apply()
        rearm()
        scope.launch {
            try {
                val c = credentials.current() ?: return@launch
                factory.platformApi(c.serverUrl).alarmRang("Device ${c.deviceId}:${c.secret}", AlarmRang(alarmId))
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                Log.w(TAG, "Could not report the ring: ${e.message}")
            } catch (e: RuntimeException) {
                Log.w(TAG, "Could not report the ring", e)
            }
        }
    }

    /** Sets the room's alarm on the server; every TV in the room gets it. Throws when that fails. */
    suspend fun set(time: String, repeatDaily: Boolean): DeviceConfig.WakeUpAlarm {
        val c = credentials.current() ?: throw IOException("Not added to a hotel")
        return factory.platformApi(c.serverUrl).setAlarm("Device ${c.deviceId}:${c.secret}", AlarmRequest(time, repeatDaily))
    }

    /** Turns the room's alarm off. Throws when that fails. */
    suspend fun clear() {
        val c = credentials.current() ?: throw IOException("Not added to a hotel")
        val response = factory.platformApi(c.serverUrl).clearAlarm("Device ${c.deviceId}:${c.secret}")
        if (!response.isSuccessful) throw HttpException(response)
    }

    private fun arm(request: Int, atMillis: Long, alarmId: String, date: String) {
        val am = alarmManager ?: return
        val operation = ringIntent(request, alarmId, date)
        val show = PendingIntent.getActivity(app, REQUEST_SHOW, Intent(app, AlarmSetActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        try {
            // An alarm clock wakes the TV from standby and survives Doze; it needs the exact-alarm permission.
            am.setAlarmClock(AlarmManager.AlarmClockInfo(atMillis, show), operation)
        } catch (e: SecurityException) {
            Log.w(TAG, "Exact alarms not allowed; the alarm may ring a little late", e)
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, operation)
        }
    }

    private fun ringIntent(request: Int, alarmId: String?, date: String?): PendingIntent =
        PendingIntent.getActivity(
            app,
            request,
            AlarmRingActivity.intent(app, alarmId.orEmpty(), date.orEmpty()),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private companion object {
        const val TAG = "WakeUpAlarms"
        const val PREFS = "wake_up"
        const val KEY_RUNG = "rung"
        const val REQUEST_RING = 7001
        const val REQUEST_SNOOZE = 7002
        const val REQUEST_SHOW = 7003
    }
}
