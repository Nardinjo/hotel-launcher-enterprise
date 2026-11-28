package com.hle.launcher.apps

import com.hle.launcher.network.DeviceConfig
import java.security.MessageDigest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AppPlanTest {
    private fun app(pkg: String, versionCode: Long? = null, releaseId: String = "r-$pkg-$versionCode", showOnHome: Boolean = true) = DeviceConfig.App(
        appId = "id-$pkg",
        packageName = pkg,
        label = pkg.substringAfterLast('.'),
        showOnHome = showOnHome,
        release = versionCode?.let { DeviceConfig.Release(releaseId, it, "v$it", "00", 10, "/api/v1/device/apps/releases/$releaseId/apk") },
    )

    private val stream = app("com.example.stream", 11)
    private val youtube = app("com.google.youtube", null)

    @Test
    fun decidesInstallUpdateRollbackOrNothing() {
        assertEquals(InstallAction.INSTALL, AppPlan.actionFor(stream, null))
        assertEquals(InstallAction.INSTALL, AppPlan.actionFor(stream, InstalledApp(10, "1.0")))
        assertEquals(InstallAction.NONE, AppPlan.actionFor(stream, InstalledApp(11, "1.1")))
        assertEquals(InstallAction.DOWNGRADE, AppPlan.actionFor(stream, InstalledApp(12, "1.2")))
        // Apps without an uploaded version are only shown, never installed.
        assertEquals(InstallAction.NONE, AppPlan.actionFor(youtube, null))
    }

    @Test
    fun installsOnlyAsDeviceOwnerAndBacksOffAfterFailures() {
        val apps = listOf(stream, youtube, app("com.example.done", 3))
        val installed = mapOf("com.example.done" to InstalledApp(3, "3"))
        assertEquals(listOf(stream), AppPlan.toInstall(apps, installed, deviceOwner = true, failures = emptyMap(), nowMillis = 0))
        assertEquals(emptyList<DeviceConfig.App>(), AppPlan.toInstall(apps, installed, deviceOwner = false, failures = emptyMap(), nowMillis = 0))

        val failed = mapOf(stream.packageName to InstallFailure(stream.release!!.id, "boom", attempts = 2, atMillis = 1_000))
        // Second failure: wait 10 minutes.
        assertEquals(1_000 + 10 * 60_000L, failed.getValue(stream.packageName).retryAtMillis())
        assertEquals(emptyList<DeviceConfig.App>(), AppPlan.toInstall(apps, installed, true, failed, nowMillis = 60_000))
        assertEquals(listOf(stream), AppPlan.toInstall(apps, installed, true, failed, nowMillis = 1_000 + 10 * 60_000L))
        // A new release is tried at once, whatever happened to the old one.
        val newer = app("com.example.stream", 12)
        assertEquals(listOf(newer), AppPlan.toInstall(listOf(newer), installed, true, failed, nowMillis = 60_000))
        // Back-off is capped at six hours.
        assertEquals(6 * 60 * 60_000L, InstallFailure("r", "x", attempts = 30, atMillis = 0).retryAtMillis())
    }

    @Test
    fun reportsEachAppState() {
        val apps = listOf(stream, youtube, app("com.example.games", 2), app("com.example.kids", 5))
        val installed = mapOf("com.google.youtube" to InstalledApp(500, "5.0"), "com.example.kids" to InstalledApp(4, "4"))
        val failures = mapOf("com.example.kids" to InstallFailure("r-com.example.kids-5", "Android refused the app", 1, 0))

        val asOwner = AppPlan.report(apps, installed, true, mapOf("com.example.stream" to AppState.DOWNLOADING), failures).apps.associateBy { it.packageName }
        assertEquals("downloading", asOwner.getValue("com.example.stream").state)
        assertNull(asOwner.getValue("com.example.stream").versionCode)
        assertEquals("installed", asOwner.getValue("com.google.youtube").state)
        assertEquals(500L, asOwner.getValue("com.google.youtube").versionCode)
        assertEquals("pending", asOwner.getValue("com.example.games").state)
        assertEquals("failed", asOwner.getValue("com.example.kids").state)
        assertEquals("Android refused the app", asOwner.getValue("com.example.kids").error)
        assertEquals(4L, asOwner.getValue("com.example.kids").versionCode)

        val standard = AppPlan.report(apps, emptyMap(), false, emptyMap(), emptyMap()).apps.associateBy { it.packageName }
        assertEquals("needs_device_owner", standard.getValue("com.example.stream").state)
        assertEquals(AppPlan.NEEDS_OWNER_MESSAGE, standard.getValue("com.example.stream").error)
        assertEquals("not_installed", standard.getValue("com.google.youtube").state)
    }

    @Test
    fun homeScreenShowsInstalledAppsInHotelOrder() {
        val hidden = app("com.example.hidden", showOnHome = false)
        val apps = listOf(youtube, stream, hidden, app("com.hle.launcher", 1))
        val installed = listOf("com.google.youtube", "com.example.hidden", "com.hle.launcher").associateWith { InstalledApp(1, "1") }
        assertEquals(listOf("com.google.youtube"), AppPlan.homeApps(apps, installed, "com.hle.launcher").map { it.packageName })
        val all = installed + ("com.example.stream" to InstalledApp(11, "1.1"))
        assertEquals(listOf("com.google.youtube", "com.example.stream"), AppPlan.homeApps(apps, all, "com.hle.launcher").map { it.packageName })
    }

    @Test
    fun checksumsAreLowerCaseHex() {
        val digest = MessageDigest.getInstance("SHA-256").digest("hotel".toByteArray())
        assertEquals(digest.joinToString("") { String.format("%02x", it) }, AppPlan.sha256Hex(digest))
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", AppPlan.sha256Hex(MessageDigest.getInstance("SHA-256").digest("abc".toByteArray())))
    }
}
