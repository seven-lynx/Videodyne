package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The TV safe area (coordinator step 294). A television that overscans cuts the outermost few percent of
 * the frame, and the guide's channel plate began at x=0, so the numbers and the yellow highlight bar of a
 * cropped set were cut. Android's television layout guidance is a 5% margin per side; at the 960x540
 * design frame that is 48 dp, and at 1280x720 it is 64 dp.
 *
 * Pure arithmetic, so the number is held here rather than by a device nobody has in the room.
 */
class TvInsetTest {

    @Test
    fun fivePercentOfEachSideOfTheDesignFrame() {
        assertEquals(48f, TvInset.edge(960f), 0.001f)
        assertEquals(64f, TvInset.edge(1280f), 0.001f)
        assertEquals(864f, TvInset.content(960f), 0.001f)
        assertEquals(1152f, TvInset.content(1280f), 0.001f)
    }

    @Test
    fun aFrameTooSmallToInsetKeepsItsWholeWidth() {
        assertEquals(0f, TvInset.edge(0f), 0f)
        assertEquals(0f, TvInset.content(0f), 0f)
    }
}
