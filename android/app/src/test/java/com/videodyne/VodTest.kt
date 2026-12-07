package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The file beside the live path (`58-anod/03-a3`): which rung a mode plays, what a pipe's offset does to the
 * film's own clock, when a place is written, and when one is worth resuming. All of it is pure arithmetic,
 * so it is held here rather than on a Fire TV that would have to play a real film to prove the same thing.
 */
class VodTest {

    @Test
    fun theDirectRungFetchesTheFileAndNeedsNoPosition() {
        assertEquals("/vod/42/file", VodRules.path(42, "direct", 0))
        // a direct file is seeked by the player itself, so the position is not in the URL
        assertEquals("/vod/42/file", VodRules.path(42, "direct", 600))
        assertEquals(0.0, VodRules.base("direct", 600), 0.0)
    }

    @Test
    fun aPipeCarriesItsStartPositionAndCountsFromIt() {
        assertEquals("/vod/42/stream?pos=600", VodRules.path(42, "remux", 600))
        assertEquals("/vod/42/stream?pos=0", VodRules.path(42, "transcode", 0))
        assertEquals(600.0, VodRules.base("remux", 600), 0.0)
        // the film's place is the offset it was asked for plus the player's clock, which restarts at zero
        assertEquals(630.5, VodRules.position(600.0, 30_500), 0.0)
        assertEquals(30.5, VodRules.position(0.0, 30_500), 0.0)
    }

    @Test
    fun aPlaceIsWrittenEveryTenSecondsAndNotBefore() {
        assertFalse(VodRules.periodAt(609.0, 600.0))
        assertTrue(VodRules.periodAt(610.0, 600.0))
        assertTrue(VodRules.periodAt(645.0, 600.0)) // a tick that arrives late still writes
    }

    @Test
    fun aFileIsFinishedAtNinetyFivePercentOfItsLength() {
        assertFalse(VodRules.done(5699.0, 6000.0))
        assertTrue(VodRules.done(5700.0, 6000.0))
        assertFalse(VodRules.done(100.0, 0.0)) // no length known: nothing is finished
    }

    @Test
    fun onlyAPlaceWorthResumingIsOffered() {
        assertFalse(VodRules.resumable(0.0, 6000.0))
        assertFalse(VodRules.resumable(4.0, 6000.0))    // the beginning dressed up as a resume
        assertTrue(VodRules.resumable(842.0, 7260.0))
        assertFalse(VodRules.resumable(5997.0, 6000.0)) // the end dressed up as a resume
        assertEquals(842.0, VodRules.resumeAt(842.0, 7260.0), 0.0)
        assertEquals(0.0, VodRules.resumeAt(2.0, 7260.0), 0.0)
        assertEquals("Resume at 14:02", VodRules.resumeLabel(842.0, 7260.0))
        assertEquals("Play from beginning", VodRules.resumeLabel(0.0, 7260.0))
    }

    @Test
    fun aClockReadsHoursOnlyWhenThereAreAny() {
        assertEquals("0:00", VodRules.clock(0.0))
        assertEquals("0:59", VodRules.clock(59.4))
        assertEquals("2:05", VodRules.clock(125.0))
        assertEquals("1:02:03", VodRules.clock(3723.0))
        assertEquals("0:00", VodRules.clock(Double.NaN))
        assertEquals("0:00", VodRules.clock(-5.0))
    }

    @Test
    fun aResumeBarDividesOnlyByALengthItHas() {
        assertEquals(0.5, VodRules.fraction(300.0, 600.0), 0.001)
        assertEquals(0.0, VodRules.fraction(300.0, 0.0), 0.0)
        assertEquals(1.0, VodRules.fraction(900.0, 600.0), 0.0)
        assertEquals(0.0, VodRules.fraction(0.0, 600.0), 0.0)
    }
}
