package com.hle.launcher.commands

import com.hle.launcher.apps.LocalAdb
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class FakeControls(var mode: ManagementMode = ManagementMode.DEVICE_OWNER) : DeviceControls {
    val calls = mutableListOf<String>()
    var volumeFixed = false
    val installed = mutableSetOf("com.netflix.ninja", "com.hle.launcher")
    override fun managementMode() = mode
    override fun isVolumeAdjustable() = !volumeFixed
    override fun setVolumePercent(percent: Int): Int { calls += "volume:$percent"; return percent }
    override fun setMuted(muted: Boolean) { calls += "muted:$muted" }
    override fun isAppInstalled(packageName: String) = packageName in installed
    override fun launchApp(packageName: String): Boolean { calls += "launch:$packageName"; return true }
    override fun goHome() { calls += "home" }
    override fun screenOff() { calls += "screenOff" }
    override fun screenOn() { calls += "screenOn" }
    override fun reboot() { calls += "reboot" }
    override fun clearAppData(packageName: String): Boolean { calls += "clear:$packageName"; return true }
    override fun ownPackageName() = "com.hle.launcher"

    /** A TV that silently ignores screens opened from the background, unless adb opens them. */
    var blocksBackground = false
    var adbAllowed = false
    private var inFront = false
    override fun launcherInFront() = !blocksBackground || inFront
    override fun mayOpenScreens() = !blocksBackground
    override suspend fun goHomeThroughAdb(): Boolean { calls += "adb:home"; if (adbAllowed) inFront = true; return adbAllowed }
    override suspend fun launchAppThroughAdb(packageName: String): Boolean? { calls += "adb:launch:$packageName"; return adbAllowed }
}

class CommandExecutorTest {
    private var reloads = 0
    private fun run(controls: FakeControls, type: String, payload: Map<String, Any?> = emptyMap()) =
        runBlocking { CommandExecutor(controls) { reloads++ }.execute(CommandRequest("c1", type, payload)) }

    @Test
    fun `runs standard commands and reports what happened`() {
        val c = FakeControls(ManagementMode.STANDARD)
        assertEquals(CommandResult.ok("Volume set to 30%"), run(c, "set_volume", mapOf("level" to 30)))
        assertTrue(run(c, "mute").succeeded)
        assertTrue(run(c, "go_home").succeeded)
        assertEquals("Opened com.netflix.ninja", run(c, "launch_app", mapOf("packageName" to "com.netflix.ninja")).message)
        assertTrue(run(c, "reload_config").succeeded)
        assertEquals(1, reloads)
        assertEquals(listOf("volume:30", "muted:true", "home", "launch:com.netflix.ninja"), c.calls)
    }

    @Test
    fun `explains why a command cannot run`() {
        val c = FakeControls(ManagementMode.STANDARD)
        assertEquals("NOT_DEVICE_OWNER", run(c, "reboot").code)
        assertEquals("NOT_DEVICE_ADMIN", run(c, "screen_off").code)
        assertEquals("NOT_DEVICE_OWNER", run(c, "clear_app_data", mapOf("packageName" to "com.netflix.ninja")).code)
        assertEquals("APP_NOT_INSTALLED", run(c, "launch_app", mapOf("packageName" to "com.example.missing")).code)
        assertEquals("INVALID_PAYLOAD", run(c, "launch_app", mapOf("packageName" to "no spaces")).code)
        assertEquals("INVALID_PAYLOAD", run(c, "set_volume", mapOf("level" to 140)).code)
        assertEquals("UNSUPPORTED", run(c, "self_destruct").code)
        c.volumeFixed = true
        assertEquals("VOLUME_FIXED", run(c, "set_volume", mapOf("level" to 10)).code)
        assertTrue(c.calls.isEmpty())
    }

    @Test
    fun `restarts only after answering and protects its own data`() {
        val c = FakeControls(ManagementMode.DEVICE_OWNER)
        val result = run(c, "reboot")
        assertTrue(result.succeeded)
        assertTrue(c.calls.isEmpty())
        assertNotNull(result.afterAnswer)
        result.afterAnswer!!.invoke()
        assertEquals(listOf("reboot"), c.calls)
        assertEquals("INVALID_PAYLOAD", run(c, "clear_app_data", mapOf("packageName" to "com.hle.launcher")).code)
        assertTrue(run(c, "clear_app_data", mapOf("packageName" to "com.netflix.ninja")).succeeded)
    }

    @Test
    fun `turns a thrown security exception into a failure`() {
        val c = object : DeviceControls by FakeControls() {
            override fun goHome() = throw SecurityException("blocked")
        }
        val result = runBlocking { CommandExecutor(c) {}.execute(CommandRequest("c", "go_home", emptyMap())) }
        assertFalse(result.succeeded)
        assertEquals("PERMISSION_DENIED", result.code)
    }

    @Test
    fun `says when the TV ignores going home or opening an app, and uses adb when it can`() {
        val c = FakeControls(ManagementMode.STANDARD).apply { blocksBackground = true }
        assertEquals("BLOCKED_BY_TV", run(c, "go_home").code)
        assertEquals("BLOCKED_BY_TV", run(c, "launch_app", mapOf("packageName" to "com.netflix.ninja")).code)
        assertEquals(listOf("home", "adb:home", "adb:launch:com.netflix.ninja"), c.calls)

        c.adbAllowed = true
        c.calls.clear()
        assertTrue(run(c, "go_home").succeeded)
        assertTrue(run(c, "launch_app", mapOf("packageName" to "com.netflix.ninja")).succeeded)
        assertEquals(listOf("home", "adb:home", "adb:launch:com.netflix.ninja"), c.calls)
    }

    private class FakeSelfUpdates(var status: LocalAdb.Status, val afterRequest: LocalAdb.Status) : SelfUpdateAccess {
        var requests = 0
        override fun status() = status
        override fun requestPermission() { requests++; status = afterRequest }
    }

    private fun allow(controls: FakeControls, access: SelfUpdateAccess?) =
        runBlocking { CommandExecutor(controls, access) {}.execute(CommandRequest("c1", "allow_self_updates", emptyMap())) }

    @Test
    fun `allows self-updates by asking the TV once`() {
        val standard = FakeControls(ManagementMode.STANDARD)
        val asked = FakeSelfUpdates(LocalAdb.Status.NOT_ALLOWED, afterRequest = LocalAdb.Status.ALLOWED)
        assertTrue(allow(standard, asked).succeeded)
        assertEquals(1, asked.requests)

        // Already allowed, or device owner: nothing to ask.
        val done = FakeSelfUpdates(LocalAdb.Status.ALLOWED, afterRequest = LocalAdb.Status.ALLOWED)
        assertTrue(allow(standard, done).succeeded)
        assertEquals(0, done.requests)
        assertTrue(allow(FakeControls(ManagementMode.DEVICE_OWNER), FakeSelfUpdates(LocalAdb.Status.NOT_ALLOWED, LocalAdb.Status.ALLOWED)).succeeded)

        // Network debugging off: the TV refuses at once.
        val refused = allow(standard, FakeSelfUpdates(LocalAdb.Status.NOT_ALLOWED, afterRequest = LocalAdb.Status.NOT_ALLOWED))
        assertEquals("NOT_ALLOWED", refused.code)
        assertEquals("NOT_SUPPORTED", allow(standard, FakeSelfUpdates(LocalAdb.Status.UNSUPPORTED, LocalAdb.Status.UNSUPPORTED)).code)
        assertEquals("UNSUPPORTED", allow(standard, null).code)
    }

    private class FakeLan(private val found: Int, private val problem: String? = null) : LanAccess {
        val started = mutableListOf<String>()
        override suspend fun scan() = found
        override fun startInstall(ip: String): String? { if (problem == null) started += ip; return problem }
    }

    private fun lan(access: LanAccess?, type: String, payload: Map<String, Any?> = emptyMap()) =
        runBlocking { CommandExecutor(FakeControls(ManagementMode.STANDARD), null, access) {}.execute(CommandRequest("c1", type, payload)) }

    @Test
    fun `finds and sets up other TVs on the network`() {
        val access = FakeLan(found = 2)
        assertEquals(CommandResult.ok("Found 2 TVs with network debugging on"), lan(access, "lan_scan"))
        assertTrue(lan(access, "lan_install", mapOf("ip" to "192.168.1.101")).succeeded)
        assertEquals(listOf("192.168.1.101"), access.started)
        assertEquals("INVALID_PAYLOAD", lan(access, "lan_install", mapOf("ip" to "77.216.148.197")).code)
        assertEquals("INVALID_PAYLOAD", lan(access, "lan_install").code)
        assertEquals("NOT_STARTED", lan(FakeLan(0, problem = "busy"), "lan_install", mapOf("ip" to "10.0.0.5")).code)
        assertEquals("UNSUPPORTED", lan(null, "lan_scan").code)
    }

    @Test
    fun `reads commands from the socket and writes answers`() {
        val request = CommandWire.parse(JSONObject("""{"id":"c9","type":"set_volume","payload":{"level":40,"x":null}}"""))!!
        assertEquals("set_volume", request.type)
        assertEquals(40, request.payload["level"])
        assertNull(request.payload["x"])
        assertNull(CommandWire.parse(JSONObject("""{"type":"mute"}""")))
        val answer = CommandWire.answer(CommandResult.fail("NOT_DEVICE_OWNER", "nope"))
        assertEquals("failed", answer.getString("status"))
        assertEquals("NOT_DEVICE_OWNER", answer.getString("code"))
    }
}
