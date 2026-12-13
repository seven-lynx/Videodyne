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

    @Test fun thePauseHoldIsInsideTheServersIdleRule() {
        // the server forgets a viewer after 25 s (src/broadcaster.js); the hold has to be well inside it
        assertTrue("a ${LiveRules.HOLD_MS} ms hold leaves nothing to spare", LiveRules.HOLD_MS <= 15_000L)
        assertTrue(LiveRules.HOLD_MS > 0L)
    }
}
