package com.videodyne

import androidx.media3.common.MediaItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveRulesTest {

    @Test fun aChannelOpensThreeSegmentsBehindAndMayFallNoFurthestFourMore() {
        // 4-second segments (src/broadcaster.js): the tune-in point, and the ceiling above it
        assertEquals("the tune-in still starts three segments behind the edge", 12_000L, LiveRules.TARGET_OFFSET_MS)
        assertTrue("a picture pinned to 1x keeps whatever drift it picks up", LiveRules.MAX_SPEED > LiveRules.MIN_SPEED)
        assertTrue("a live picture must never be slowed to keep itself in sync", LiveRules.MIN_SPEED >= 1f)
    }

    @Test fun theCeilingIsTheConfigurationThePlayerIsHanded() {
        val asked = MediaItem.LiveConfiguration.Builder()
            .setTargetOffsetMs(12_000L)
            .setMinPlaybackSpeed(1f)
            .setMaxPlaybackSpeed(1.2f)
            .build()
        assertEquals("startStream builds its own numbers, so the rule is decoration", asked, LiveRules.liveConfig())
    }

    @Test fun aSkippedBreakHopsOnlyOnceACushionOfProgramFollowsTheCut() {
        val cut = 60_000L
        assertTrue("the press itself must not park the picture at an encoder back at 1x", !LiveRules.hopReady(cut, cut))
        assertTrue("a hop a second early still starves it", !LiveRules.hopReady(cut + LiveRules.HOP_CUSHION_MS - 1, cut))
        assertTrue("the cushion is where the hop lands on a buffered program", LiveRules.hopReady(cut + LiveRules.HOP_CUSHION_MS, cut))
        assertTrue("no press armed, no hop", !LiveRules.hopReady(cut + 60_000, 0L))
        assertTrue("a window that cannot say its length never hops", !LiveRules.hopReady(0L, cut))
    }

    // #305: the 1.2x band is for drift nobody asked for; a rewind or pause stays where the viewer put it
    @Test fun aPictureTheViewerPlacedBehindPlaysAtUnitSpeedUntilReturned() {
        assertEquals("a rewind or a pause is honoured at 1x, not walked back at 1.2x", 1f, LiveRules.speed(held = true, wanted = LiveRules.MAX_SPEED), 0f)
        assertEquals("drift nobody asked for still closes at the band", 1.2f, LiveRules.speed(held = false, wanted = LiveRules.MAX_SPEED), 0f)
        assertEquals("the band never exceeds its ceiling", 1.2f, LiveRules.speed(held = false, wanted = 2f), 0f)
        assertEquals("a picture the viewer placed behind is never slowed below 1x", 1f, LiveRules.speed(held = true, wanted = 0.5f), 0f)
    }

    @Test fun aFilmStepsTheFiveRatesAndEndsWithoutWrapping() {
        // `public/ondemand.js:SPEEDS`, the same five numbers a browser's transport steps through
        assertEquals(listOf(0.5f, 1f, 1.25f, 1.5f, 2f), LiveRules.SPEEDS)
        assertEquals("1x", LiveRules.speedLabel(1f))
        assertEquals("1.25x", LiveRules.speedLabel(1.25f))
        assertEquals("0.5x", LiveRules.speedLabel(0.5f))
        assertEquals("2x", LiveRules.speedLabel(2f))
        // faster from 1x, and the top is the top: past 2x is not 0.5x
        assertEquals(1.25f, LiveRules.speedStep(1f, 1), 0f)
        assertEquals(1.5f, LiveRules.speedStep(1.25f, 1), 0f)
        assertEquals(2f, LiveRules.speedStep(1.5f, 1), 0f)
        assertEquals(2f, LiveRules.speedStep(2f, 1), 0f)
        assertEquals(1f, LiveRules.speedStep(1.25f, -1), 0f)
        assertEquals(0.5f, LiveRules.speedStep(0.5f, -1), 0f)
        // a rate the five do not hold snaps to the nearest one before it steps
        assertEquals(1.25f, LiveRules.speedStep(1.1f, 1), 0f)
        // a live channel's own rate is the catch-up band's, never this control's (#305)
        assertEquals(1f, LiveRules.speedStep(1f, 1, live = true), 0f)
        assertEquals(1.2f, LiveRules.speedStep(1.2f, -1, live = true), 0f)
    }

    @Test fun oneChipCyclesTheRatesAndWrapsPastTheTop() {
        // A phone's transport has one speed chip and a thumb has one direction, so the chip steps forward and
        // comes back round to 0.5x rather than climbing to 2x and stopping there with no way down.
        assertEquals(1.25f, LiveRules.speedCycle(1f), 0f)
        assertEquals(1.5f, LiveRules.speedCycle(1.25f), 0f)
        assertEquals(2f, LiveRules.speedCycle(1.5f), 0f)
        assertEquals(0.5f, LiveRules.speedCycle(2f), 0f) // past the top is the bottom of the five, not a stop
        assertEquals(1f, LiveRules.speedCycle(0.5f), 0f)
        // a rate the five do not hold snaps to the nearest one before it steps, the same way a key does
        assertEquals(1f, LiveRules.speedCycle(0.4f), 0f)
        assertEquals(1.25f, LiveRules.speedCycle(1.1f), 0f)
        // a live channel's rate is the catch-up band's: the chip never changes how fast the broadcast runs
        assertEquals(1f, LiveRules.speedCycle(1f, live = true), 0f)
        assertEquals(1.2f, LiveRules.speedCycle(1.2f, live = true), 0f)
    }

}
