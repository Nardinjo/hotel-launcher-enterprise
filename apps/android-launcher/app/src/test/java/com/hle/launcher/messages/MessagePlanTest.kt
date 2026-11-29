package com.hle.launcher.messages

import com.hle.launcher.network.DeviceConfig.Message
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MessagePlanTest {
    private val now = MessagePlan.parseIso("2026-11-29T10:00:00.000Z")!!

    private fun message(id: String, kind: String = "message", expires: String = "2026-11-29T12:00:00.000Z", read: Boolean = false) =
        Message(id, kind, "Title $id", "Body", "2026-11-29T09:00:00.000Z", expires, read)

    @Test
    fun parsesServerTimes() {
        assertEquals(1_795_946_400_000L, MessagePlan.parseIso("2026-11-29T10:00:00.000Z"))
        assertEquals(1_795_946_400_000L, MessagePlan.parseIso("2026-11-29T10:00:00Z"))
        assertNull(MessagePlan.parseIso("tomorrow"))
    }

    @Test
    fun dropsExpiredMessagesAndKeepsLocalReads() {
        val list = listOf(message("a"), message("b", expires = "2026-11-29T09:59:59.000Z"), message("c", expires = "not a time"))
        val visible = MessagePlan.visible(list, setOf("a"), now)
        assertEquals(listOf("a", "c"), visible.map { it.id })
        assertEquals(listOf(true, false), visible.map { it.read })
    }

    @Test
    fun emergencyHasItsOwnScreen() {
        val list = listOf(message("e", kind = MessagePlan.EMERGENCY), message("m1"), message("m2", read = true))
        assertEquals("e", MessagePlan.emergency(list)?.id)
        assertEquals(listOf("m1", "m2"), MessagePlan.inbox(list).map { it.id })
        assertEquals(1, MessagePlan.unreadCount(list))
        assertNull(MessagePlan.emergency(list.drop(1)))
    }

    @Test
    fun opensEachNewMessageOnce() {
        val list = listOf(message("new2"), message("new1"), message("old", read = true))
        assertEquals("new2", MessagePlan.nextPopup(list, emptySet())?.id)
        assertEquals("new1", MessagePlan.nextPopup(list, setOf("new2"))?.id)
        assertNull(MessagePlan.nextPopup(list, setOf("new1", "new2")))
    }
}
