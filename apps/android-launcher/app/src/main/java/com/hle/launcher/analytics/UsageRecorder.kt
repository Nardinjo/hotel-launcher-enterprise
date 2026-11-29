package com.hle.launcher.analytics

import android.util.Log
import com.hle.launcher.database.UsageDao
import com.hle.launcher.database.UsageEventEntry
import com.hle.launcher.enrollment.CredentialStore
import com.hle.launcher.network.ApiClientFactory
import com.hle.launcher.network.UsageUpload
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Records what guests watch and open, keeps it in the database so nothing is lost offline or
 * across restarts, and uploads it to the server shortly after it happens and every few minutes.
 */
class UsageRecorder(
    private val scope: CoroutineScope,
    private val dao: UsageDao,
    private val credentials: CredentialStore,
    private val factory: ApiClientFactory,
) {
    private val nudges = Channel<Unit>(Channel.CONFLATED)
    private val uploading = Mutex()

    /** Viewing sessions of the live TV player. */
    val viewing = ViewingTracker(System::currentTimeMillis, ::newId, ::save)

    fun appOpened(packageName: String, label: String) {
        save(UsageEvent(newId(), KIND_APP, packageName, label, System.currentTimeMillis(), 0))
    }

    fun start() {
        scope.launch {
            while (isActive) {
                // Wait for something new or the regular interval, then let a channel-hopping guest settle.
                withTimeoutOrNull(UPLOAD_EVERY_MS) { nudges.receive() }
                delay(SETTLE_MS)
                upload()
            }
        }
    }

    private fun save(event: UsageEvent) {
        scope.launch {
            dao.insert(UsageEventEntry(event.id, event.kind, event.subject, event.label, event.startedAt, event.seconds))
            if (dao.count() > UsagePlan.KEEP) dao.trim(UsagePlan.KEEP)
            nudges.trySend(Unit)
        }
    }

    private suspend fun upload() = uploading.withLock {
        val c = credentials.current() ?: return@withLock
        val auth = "Device ${c.deviceId}:${c.secret}"
        while (true) {
            val batch = dao.oldest(UsagePlan.BATCH)
            if (batch.isEmpty()) return@withLock
            val body = UsageUpload(batch.map { UsageUpload.Event(it.id, it.kind, it.subject, it.label, UsagePlan.isoUtc(it.startedAt), it.seconds) })
            try {
                val response = factory.platformApi(c.serverUrl).uploadUsage(auth, body)
                // 422: the server will never take this batch (a clock far off, say); drop it rather than retry forever.
                if (!response.isSuccessful && response.code() != 422) {
                    Log.w(TAG, "Usage upload failed with HTTP ${response.code()}")
                    return@withLock
                }
                dao.delete(batch.map { it.id })
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                Log.w(TAG, "Usage upload failed: ${e.message}")
                return@withLock
            }
        }
    }

    private fun newId(): String = UUID.randomUUID().toString()

    companion object {
        private const val TAG = "UsageRecorder"
        private const val UPLOAD_EVERY_MS = 10 * 60_000L
        private const val SETTLE_MS = 60_000L
    }
}
