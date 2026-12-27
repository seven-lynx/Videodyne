package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The guide's vertical budget.
 *
 * The television draws everything on a 540 dp canvas and scales it (`WbtvRoot`: `u = maxHeight / 540`),
 * so a 1080p Fire TV Stick at 320 dpi is 540 dp tall with `u = 1` and the same stick at 720p is 360 dp
 * tall with `u = 2/3`. The pinned band under the grid is gone: a television page keeps whole rows and
 * stretches them to the bottom edge, so there is no dead gap and no row the band used to cut.
 */
class GuideLayoutTest {
    private val header = 172f // Header, or LibraryHeader in the same place
    private val toolbar = 30f // Toolbar

    /** The height the guide itself gets, below the header and the chips, in design units scaled by u. */
    private fun area(canvas: Float, u: Float) = canvas - (header + toolbar) * u

    @Test
    fun at1080pTheRowsFillEverythingUnderTheRuler() {
        val a = area(540f, 1f)
        val p = GuideLayout.plan(a, channels = 7, u = 1f)
        assertEquals(7, p.gridRows)
        // the last row ends at the bottom edge: 24 dp of ruler, then 7 rows of the rest
        assertEquals(a, GuideLayout.RULER + p.rowH * p.gridRows, 0.01f)
        assertTrue(p.rowH > 44f && p.rowH < 46f)
    }

    @Test
    fun at720pTheSameRowCountFillsTheSmallerCanvas() {
        val u = 2f / 3f
        val a = area(360f, u)
        val p = GuideLayout.plan(a, channels = 7, u = u)
        assertEquals(7, p.gridRows)
        assertEquals(a, GuideLayout.RULER * u + p.rowH * p.gridRows, 0.01f)
    }

    @Test
    fun everyCanvasHeightFillsTheAreaWithoutAPartialRow() {
        // sweep the heights a television can report: no partial row, no gap under the last one
        for (canvas in 300..900 step 10) {
            val u = canvas / 540f
            val a = area(canvas.toFloat(), u)
            for (channels in 0..12) {
                val p = GuideLayout.plan(a, channels, u)
                assertTrue("canvas $canvas channels $channels: no row", p.gridRows >= 0)
                assertTrue("canvas $canvas channels $channels: more rows than channels", p.gridRows <= channels)
                if (channels > 0) assertTrue("canvas $canvas channels $channels: no row", p.gridRows >= 1)
                if (p.gridRows > 0) {
                    assertEquals(
                        "canvas $canvas channels $channels: a gap under the last row",
                        a - GuideLayout.RULER * u,
                        p.rowH * p.gridRows,
                        0.02f,
                    )
                }
            }
        }
    }

    @Test
    fun theGridNeverReservesRowsForChannelsItDoesNotHave() {
        val p = GuideLayout.plan(338f, channels = 2, u = 1f)
        assertEquals(2, p.gridRows)
        assertEquals((338f - GuideLayout.RULER) / 2f, p.rowH, 0.01f)
    }

    @Test
    fun noChannelsIsNoRowsAndNoHeight() {
        val p = GuideLayout.plan(338f, channels = 0, u = 1f)
        assertEquals(0, p.gridRows)
        assertEquals(0f, p.rowH, 0f)
    }

    @Test
    fun aStationPageShowsAWindowOfStationsThatFollowsTheCursor() {
        assertEquals(6, GuideLayout.musicRows(338f, 1f)) // (338 - 24) / 46
        // nine stations, six rows: the window slides only when the cursor would leave it
        assertEquals(0, GuideLayout.stationWindow(6, 9, 0))
        assertEquals(0, GuideLayout.stationWindow(6, 9, 5))
        assertEquals(1, GuideLayout.stationWindow(6, 9, 6))
        assertEquals(3, GuideLayout.stationWindow(6, 9, 8))
        // fewer stations than rows never scrolls, and a cursor past the end is clamped
        assertEquals(0, GuideLayout.stationWindow(6, 2, 1))
        assertEquals(0, GuideLayout.stationWindow(6, 2, 9))
    }
}
