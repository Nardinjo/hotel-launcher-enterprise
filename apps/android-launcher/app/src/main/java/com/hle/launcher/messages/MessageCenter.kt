package com.hle.launcher.messages

import android.content.Context
import android.content.Intent
import android.util.Log
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.DeviceConfig.Message
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** What the TV shows of the hotel's messages now. */
data class Inbox(
    val messages: List<Message> = emptyList(),
    /** The hotel's time zone, for showing when messages arrived. */
    val timeZone: String? = null,
) {
    val emergency: Message? get() = MessagePlan.emergency(messages)
    val inbox: List<Message> get() = MessagePlan.inbox(messages)
    val unread: Int get() = MessagePlan.unreadCount(messages)
}

/**
 * Keeps the hotel's messages from the configuration, drops them as they expire, and opens them:
 * a new message opens by itself when nobody is using another app (home screen, signage or the
 * screensaver), and an emergency broadcast fills the screen at once, over any app where Android
 * allows it (device-owner TVs), otherwise as soon as the home screen shows.
 */
class MessageCenter(
    context: Context,
    private val scope: CoroutineScope,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
    private val config: Flow<DeviceConfig?>,
    /** The home screen, signage or the screensaver is showing. */
    private val unattended: StateFlow<Boolean>,
) {
    private val app = context.applicationContext
    private val readHere = MutableStateFlow<Set<String>>(emptySet())
    private val unsent = mutableSetOf<String>()
    private val sending = Mutex()
    private val shown = mutableSetOf<String>()
    private val _inbox = MutableStateFlow(Inbox())
    val inbox: StateFlow<Inbox> = _inbox.asStateFlow()

    /** Set by EmergencyActivity while it is on screen. */
    @Volatile var emergencyShowing: Boolean = false

    private val ticks = flow {
        while (true) {
            emit(Unit)
            delay(TICK_MS)
        }
    }

    fun start() {
        scope.launch {
            combine(config, readHere, ticks) { c, read, _ ->
                Inbox(MessagePlan.visible(c?.messages.orEmpty(), read, System.currentTimeMillis()), c?.hotel?.timezone)
            }.collect { next ->
                _inbox.value = next
                // Reads that could not reach the server go again with each new configuration.
                if (unsent.isNotEmpty()) sendReads()
                present()
            }
        }
        scope.launch { unattended.collect { if (it) present() } }
    }

    /** Opens what needs opening: the emergency screen first, then one new message. */
    fun present() {
        val state = _inbox.value
        val emergency = state.emergency
        if (emergency != null) {
            if (!emergencyShowing) open(EmergencyActivity::class.java, emergency.id)
            return
        }
        if (!unattended.value) return
        val next = MessagePlan.nextPopup(state.messages, synchronized(shown) { shown.toSet() }) ?: return
        synchronized(shown) { shown += next.id }
        open(MessageActivity::class.java, next.id)
    }

    /** The guest saw a message, or acknowledged an emergency broadcast. */
    fun markRead(id: String) {
        if (id in readHere.value) return
        readHere.value = readHere.value + id
        synchronized(unsent) { unsent += id }
        scope.launch { sendReads() }
    }

    private suspend fun sendReads() = sending.withLock {
        val c = credentials.current() ?: return@withLock
        for (id in synchronized(unsent) { unsent.toList() }) {
            try {
                val response = factory.platformApi(c.serverUrl).markMessageRead("Device ${c.deviceId}:${c.secret}", id)
                // 404: withdrawn, expired or no longer for this TV; nothing to retry.
                if (response.isSuccessful || response.code() == 404) synchronized(unsent) { unsent -= id }
                else Log.w(TAG, "Read receipt failed with HTTP ${response.code()}")
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                Log.w(TAG, "Read receipt failed: ${e.message}")
                return@withLock
            }
        }
    }

    private fun open(activity: Class<*>, id: String) {
        scope.launch(Dispatchers.Main) {
            runCatching {
                app.startActivity(
                    Intent(app, activity)
                        .putExtra(EXTRA_MESSAGE_ID, id)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
                )
            }.onFailure { Log.w(TAG, "Could not open ${activity.simpleName}", it) }
        }
    }

    companion object {
        const val EXTRA_MESSAGE_ID = "messageId"
        private const val TAG = "MessageCenter"
        private const val TICK_MS = 30_000L
    }
}
