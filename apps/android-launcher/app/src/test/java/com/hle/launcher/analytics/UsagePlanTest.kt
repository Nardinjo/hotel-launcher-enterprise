package com.hle.launcher.analytics

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UsagePlanTest {
    private var now = 1_795_946_400_000L
    private var ids = 0
    private val recorded = mutableListOf<UsageEvent>()
    private val tracker = ViewingTracker({ now }, { "e${++ids}" }, { recorded += it })

    @Test
    fun countsTimeOnEachChannelUntilTheGuestMovesOn() {
        tracker.playing("news", "News 24")
        now += 25 * 60_000
        tracker.playing("news", "News 24")
        now += 5 * 60_000
        tracker.playing("sport", "Sport One")
        now += 90_000
        tracker.stopped()
        assertEquals(
            listOf(
                UsageEvent("e1", KIND_CHANNEL, "news", "News 24", 1_795_946_400_000L, 1800),
                UsageEvent("e2", KIND_CHANNEL, "sport", "Sport One", 1_795_948_200_000L, 90),
            ),
            recorded,
        )
    }

    @Test
    fun skipsZappingAndCapsRunawaySessions() {
        tracker.playing("a", "A")
        now += 4_000
        tracker.playing("b", "B")
        now += 3 * 86_400_000L
        tracker.stopped()
        tracker.stopped()
        assertEquals(1, recorded.size)
        assertEquals("b", recorded[0].subject)
        assertEquals(ViewingTracker.MAX_SECONDS, recorded[0].seconds)
    }

    @Test
    fun formatsTimesTheWayTheServerReadsThem() {
        assertEquals("2026-11-29T10:00:00.000Z", UsagePlan.isoUtc(1_795_946_400_000L))
        assertTrue(UsagePlan.BATCH <= 500)
    }
}
