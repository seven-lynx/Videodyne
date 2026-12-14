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

}
