package com.hle.launcher.assist

import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Base64
import android.util.Log
import com.hle.launcher.R
import com.hle.launcher.apps.LocalAdb
import io.socket.client.Ack
import io.socket.client.Socket
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

data class AssistSessionState(
    val id: String,
    val staffName: String,
    val consentSeconds: Int,
    val active: Boolean,
)

/**
 * The TV side of remote assistance. Staff start a session from the web admin; when a guest is
 * checked in they must allow it first. While it is active the TV shows a notice, streams its
 * screen about once a second and carries out the keys staff press.
 */
class AssistController(
    context: Context,
    private val scope: CoroutineScope,
    private val tracker: ActivityTracker,
    private val capturer: ScreenCapturer,
    private val keys: KeyPresser,
    private val logs: LogCollector,
    private val adb: LocalAdb,
) {
    private val app = context.applicationContext
    private val _session = MutableStateFlow<AssistSessionState?>(null)
    val session: StateFlow<AssistSessionState?> = _session.asStateFlow()

    @Volatile private var socket: Socket? = null
    private var streamJob: Job? = null
    private var noticeJob: Job? = null

    fun attach(socket: Socket) {
        this.socket = socket
        socket.on(EVENT_START) { args -> onStart(args.firstOrNull() as? JSONObject, args.lastOrNull() as? Ack) }
        socket.on(EVENT_KEY) { args -> onKey(args.firstOrNull() as? JSONObject, args.lastOrNull() as? Ack) }
        socket.on(EVENT_END) { args ->
            val id = (args.firstOrNull() as? JSONObject)?.optString("sessionId")
            if (id != null && id == _session.value?.id) stop()
        }
        socket.on(EVENT_LOGS) { args -> onLogs(args.lastOrNull() as? Ack) }
        socket.on(EVENT_SCREENSHOT) { args -> onScreenshot(args.firstOrNull() as? JSONObject, args.lastOrNull() as? Ack) }
    }

    /** The connection is going away for good: tell the server the TV ended the session. */
    fun detach(socket: Socket) {
        _session.value?.let { socket.emit(EVENT_ENDED, JSONObject().put("sessionId", it.id)) }
        stop()
        if (this.socket === socket) this.socket = null
    }

    /** Ends the session on the TV only, e.g. when the connection dropped and the server already ended it. */
    @Synchronized
    fun stop() {
        streamJob?.cancel()
        noticeJob?.cancel()
        streamJob = null
        noticeJob = null
        if (_session.value != null) Log.i(TAG, "Remote assistance ended")
        adb.closeKeyConnection()
        _session.value = null
        scope.launch(Dispatchers.Main) {
            AssistAccessibilityService.current?.hideNotice()
            tracker.front?.let(AssistNotice::detach)
        }
    }

    /** The guest's answer from the consent prompt. */
    fun answerConsent(sessionId: String, granted: Boolean) {
        val current = _session.value ?: return
        if (current.id != sessionId || current.active) return
        socket?.emit(EVENT_CONSENT, JSONObject().put("sessionId", sessionId).put("granted", granted))
        if (granted) begin(current) else stop()
    }

    private fun onStart(message: JSONObject?, ack: Ack?) {
        val id = message?.optString("sessionId").orEmpty()
        if (ack == null) return
        if (id.isBlank()) {
            ack.call(answer(false, "Malformed request"))
            return
        }
        if (_session.value?.id != id) stop()
        val state = AssistSessionState(
            id = id,
            staffName = message?.optString("staffName").orEmpty().ifBlank { app.getString(R.string.assist_staff_fallback) },
            consentSeconds = message?.optInt("consentSeconds", DEFAULT_CONSENT_SECONDS) ?: DEFAULT_CONSENT_SECONDS,
            active = false,
        )
        _session.value = state
        ack.call(answer(true))
        Log.i(TAG, "Remote assistance requested by ${state.staffName}")
        if (message?.optBoolean("needsConsent") == true) askGuest(state) else begin(state)
    }

    private fun askGuest(state: AssistSessionState) {
        val intent = Intent(app, ConsentActivity::class.java)
            .putExtra(ConsentActivity.EXTRA_SESSION_ID, state.id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        // If Android blocks the prompt the server ends the session when consent times out.
        runCatching { app.startActivity(intent) }.onFailure { Log.w(TAG, "Could not show the consent prompt", it) }
    }

    @Synchronized
    private fun begin(state: AssistSessionState) {
        val active = state.copy(active = true)
        _session.value = active
        val notice = app.getString(R.string.assist_notice, active.staffName)
        noticeJob?.cancel()
        noticeJob = scope.launch(Dispatchers.Main) {
            combine(tracker.changes, AssistAccessibilityService.connected) { _, _ -> Unit }.collect {
                val service = AssistAccessibilityService.current
                val front = tracker.front
                if (service != null) {
                    service.showNotice(notice)
                    front?.let(AssistNotice::detach)
                } else {
                    front?.let { AssistNotice.attach(it, notice) }
                }
            }
        }
        streamJob?.cancel()
        streamJob = scope.launch { stream(active.id) }
    }

    private suspend fun stream(sessionId: String) {
        var lastState: String? = null
        while (scope.isActive && _session.value?.id == sessionId) {
            val socket = socket ?: break
            val state = stateMessage(sessionId)
            if (state.toString() != lastState) {
                socket.emit(EVENT_STATE, state)
                lastState = state.toString()
            }
            val frame = runCatching { capturer.capture() }.onFailure { Log.w(TAG, "Screen capture failed", it) }.getOrNull()
            if (frame != null && _session.value?.id == sessionId) {
                socket.emit(
                    EVENT_FRAME,
                    JSONObject().put("sessionId", sessionId).put("image", frame.jpeg).put("width", frame.width).put("height", frame.height),
                )
            }
            delay(AssistPlan.FRAME_INTERVAL_MS)
        }
    }

    private suspend fun stateMessage(sessionId: String): JSONObject {
        val launcherInFront = withContext(Dispatchers.Main) { tracker.front != null }
        val reach = currentReach()
        val foreground = if (launcherInFront) app.packageName else AssistAccessibilityService.foregroundPackage
        return JSONObject()
            .put("sessionId", sessionId)
            .put("screen", reach.screen.wire)
            .put("keys", reach.keys.wire)
            .put("foregroundApp", foreground ?: JSONObject.NULL)
    }

    private fun currentReach(): AssistReach =
        AssistPlan.reach(AssistAccessibilityService.current != null, Build.VERSION.SDK_INT, adb.allowed)

    /** Staff asked for one picture of the screen. The server only asks when no guest is checked in, or the guest allowed a session. */
    private fun onScreenshot(message: JSONObject?, ack: Ack?) {
        if (ack == null) return
        val staff = message?.optString("staffName").orEmpty().ifBlank { "staff" }
        scope.launch {
            Log.i(TAG, "Screenshot requested by $staff")
            val frame = runCatching { capturer.capture() }.onFailure { Log.w(TAG, "Screenshot failed", it) }.getOrNull()
            val reach = currentReach()
            if (frame == null) {
                val launcherInFront = withContext(Dispatchers.Main) { tracker.front != null }
                ack.call(answer(false, AssistPlan.screenshotError(launcherInFront, reach.screen == Reach.FULL)))
                return@launch
            }
            ack.call(
                answer(true)
                    // Base64 text, so the picture travels in the acknowledgement as plain JSON.
                    .put("image", Base64.encodeToString(frame.jpeg, Base64.NO_WRAP))
                    .put("width", frame.width)
                    .put("height", frame.height)
                    .put("reach", reach.screen.wire),
            )
        }
    }

    private fun onKey(message: JSONObject?, ack: Ack?) {
        if (ack == null) return
        val current = _session.value
        val key = AssistKey.fromWire(message?.optString("key"))
        when {
            current == null || current.id != message?.optString("sessionId") -> ack.call(answer(false, "No assistance session on this TV"))
            !current.active -> ack.call(answer(false, "Waiting for the guest to allow it"))
            key == null -> ack.call(answer(false, "Unknown key"))
            else -> scope.launch {
                // A real key press through adb works in every app; otherwise the launcher's own ways.
                if (AssistPlan.viaAdb(key, adb.allowed) && adb.pressKey(key.keyCode)) {
                    ack.call(answer(true))
                    return@launch
                }
                val error = withContext(Dispatchers.Main) {
                    runCatching { keys.press(key) }.getOrElse { it.message ?: "The key could not be pressed" }
                }
                ack.call(answer(error == null, error))
            }
        }
    }

    private fun onLogs(ack: Ack?) {
        if (ack == null) return
        scope.launch {
            runCatching { logs.collect() }
                .onSuccess { ack.call(answer(true).put("text", it)) }
                .onFailure { ack.call(answer(false, "Could not read the TV's logs: ${it.message}")) }
        }
    }

    private fun answer(ok: Boolean, error: String? = null): JSONObject =
        JSONObject().put("ok", ok).apply { if (error != null) put("error", error) }

    private companion object {
        const val TAG = "AssistController"
        const val EVENT_START = "assistStart"
        const val EVENT_KEY = "assistKey"
        const val EVENT_END = "assistEnd"
        const val EVENT_LOGS = "assistLogs"
        const val EVENT_SCREENSHOT = "assistScreenshot"
        const val EVENT_CONSENT = "assistConsent"
        const val EVENT_STATE = "assistState"
        const val EVENT_FRAME = "assistFrame"
        const val EVENT_ENDED = "assistEnded"
        const val DEFAULT_CONSENT_SECONDS = 60
    }
}
