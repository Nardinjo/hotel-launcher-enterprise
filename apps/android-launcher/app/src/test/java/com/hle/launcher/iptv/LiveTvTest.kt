package com.hle.launcher.iptv

import com.hle.launcher.network.ChannelList
import com.hle.launcher.network.DeviceConfig
import com.hle.launcher.network.Guide
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveTvTest {
    private fun channel(number: Int, id: String = "c$number") = ChannelList.Channel(id = id, number = number, name = "Channel $number", streamUrl = "http://tv/$number.m3u8")
    private val lineup = listOf(channel(5), channel(1), channel(2), channel(10))

    @Test
    fun zapsUpAndDownWithWrapAround() {
        val nav = ChannelNavigator(lineup)
        assertEquals(listOf(1, 2, 5, 10), nav.channels.map { it.number })
        assertEquals(1, nav.start(null)?.number)
        assertEquals(2, nav.up()?.number)
        assertEquals(1, nav.down()?.number)
        assertEquals(10, nav.down()?.number)
        assertEquals(1, nav.up()?.number)
    }

    @Test
    fun resumesTheRememberedChannelAndGoesBackToTheLastOne() {
        val nav = ChannelNavigator(lineup)
        assertEquals(5, nav.start("c5")?.number)
        assertEquals(1, ChannelNavigator(lineup).start("gone")?.number)
        assertEquals(10, nav.byNumber(10)?.number)
        assertEquals(5, nav.last()?.number)
        assertEquals(10, nav.last()?.number)
        assertNull(ChannelNavigator(emptyList()).start("c1"))
        assertNull(ChannelNavigator(emptyList()).up())
    }

    @Test
    fun typedNumbersJumpToThatChannelOrTheNextOneAbove() {
        val nav = ChannelNavigator(lineup)
        nav.start(null)
        assertEquals(5, nav.byNumber(5)?.number)
        assertEquals(10, nav.byNumber(6)?.number)
        assertNull(nav.byNumber(11))
        assertEquals(10, nav.current?.number)
    }

    @Test
    fun collectsDigitsUntilCommitted() {
        val entry = NumberEntry(maxDigits = 3)
        assertFalse(entry.type(0))
        assertEquals("", entry.digits)
        assertFalse(entry.type(1))
        assertFalse(entry.type(0))
        assertTrue(entry.type(4))
        assertEquals(104, entry.commit())
        assertNull(entry.commit())
        entry.type(7)
        entry.clear()
        assertNull(entry.commit())
    }

    @Test
    fun findsWhatIsOnNowAndNext() {
        val guide = Guide(
            from = "2026-11-28T16:00:00.000Z",
            to = "2026-11-28T20:00:00.000Z",
            programmes = listOf(
                Guide.Programme("c1", "Later", start = "2026-11-28T18:00:00.000Z", end = "2026-11-28T19:00:00.000Z"),
                Guide.Programme("c1", "News", description = "Headlines", start = "2026-11-28T17:00:00.000Z", end = "2026-11-28T18:00:00.000Z"),
                Guide.Programme("c2", "Broken", start = "tomorrow", end = "2026-11-28T18:00:00.000Z"),
            ),
        )
        val index = GuideIndex(guide)
        val at = parseIsoMillis("2026-11-28T17:15:00.000Z")!!
        val now = index.now("c1", at)!!
        assertEquals("News", now.title)
        assertEquals(0.25f, now.progress(at), 0.001f)
        assertEquals("Later", index.next("c1", at)?.title)
        assertNull(index.now("c2", at))
        assertEquals(parseIsoMillis("2026-11-28T19:00:00Z"), index.endsAt)
        assertNull(GuideIndex(null).endsAt)
    }

    @Test
    fun parsesServerTimestamps() {
        assertEquals(1_795_885_200_000L, parseIsoMillis("2026-11-28T17:00:00.000Z"))
        assertEquals(1_795_885_200_500L, parseIsoMillis("2026-11-28T17:00:00.5Z"))
        assertEquals(1_795_885_200_000L, parseIsoMillis("2026-11-28T18:00:00+01:00"))
        assertEquals(1_795_885_200_000L, parseIsoMillis("2026-11-28T12:00:00-0500"))
        assertNull(parseIsoMillis("28/11/2026"))
    }

    @Test
    fun plansWhatToDownload() {
        val iptv = DeviceConfig.Iptv(lineupId = "l1", version = 3, channelCount = 4, guideUpdatedAt = "g1")
        val cached = ChannelList(lineupId = "l1", version = 3, channels = lineup)
        val now = 10_000_000L
        assertEquals(SyncPlan(clear = false, channels = false, guide = false), SyncPlan.of(iptv, cached, "g1", now - 60_000, now))
        assertEquals(SyncPlan(clear = false, channels = true, guide = true), SyncPlan.of(iptv.copy(version = 4), cached, "g1", now, now))
        assertEquals(SyncPlan(clear = false, channels = true, guide = true), SyncPlan.of(iptv.copy(lineupId = "l2"), cached, "g1", now, now))
        assertEquals(SyncPlan(clear = false, channels = true, guide = true), SyncPlan.of(iptv, null, null, 0, now))
        assertEquals(SyncPlan(clear = false, channels = false, guide = true), SyncPlan.of(iptv.copy(guideUpdatedAt = "g2"), cached, "g1", now, now))
        assertEquals(SyncPlan(clear = false, channels = false, guide = true), SyncPlan.of(iptv, cached, "g1", now - SyncPlan.GUIDE_MAX_AGE_MS - 1, now))
        assertEquals(SyncPlan(clear = true, channels = false, guide = false), SyncPlan.of(null, cached, "g1", now, now))
        assertEquals(SyncPlan(clear = false, channels = false, guide = false), SyncPlan.of(null, null, null, 0, now))
    }
}
