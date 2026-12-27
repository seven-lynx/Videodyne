package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The guide's vertical budget.
 *
 * The television draws everything on a 540 dp canvas and scales it (`WbtvRoot`: `u = maxHeight / 540`),
 * so a 1080p Fire TV Stick at 320 dpi is 540 dp tall with `u = 1` and the same stick at 720p is 360 dp
 * tall with `u = 2/3`. The band's own height used to be taken after the grid had already claimed what
 * was left, which cut the last channel row in half behind the band's top edge; these cases pin the
 * order the other way round, and pin that only whole rows are ever drawn.
 */
class GuideLayoutTest {
    private val header = 172f // Header, or LibraryHeader in the same place
    private val toolbar = 30f // Toolbar

    /** The height the guide itself gets, below the header and the chips, in design units scaled by u. */
    private fun area(canvas: Float, u: Float) = canvas - (header + toolbar) * u

    private fun band(u: Float, rows: Int) = GuideLayout.bandHeight(rows, u)

    @Test
    fun at1080pTheGridKeepsThreeWholeRowsAndTheBandThreeOfItsOwn() {
        val p = GuideLayout.plan(area(540f, 1f), channels = 7, stations = 5, u = 1f)
        assertEquals(3, p.gridRows)
        assertEquals(3, p.bandRows)
        // the band is 24 dp of axis and three rows of the grid's own 46 dp
        assertEquals(162.0, band(1f, p.bandRows).toDouble(), 0.01)
        // 24 dp of ruler, 3 x 46 dp of grid, then the rule, then the band: never a fourth row behind it
        assertTrue(24f + 3 * 46f + GuideLayout.RULE <= 338f - band(1f, p.bandRows))
    }

    @Test
    fun at720pTheSameRowCountsSurviveTheSmallerCanvas() {
        val u = 2f / 3f
        val p = GuideLayout.plan(area(360f, u), channels = 7, stations = 5, u = u)
        assertEquals(3, p.gridRows)
        assertEquals(3, p.bandRows)
        assertTrue(band(u, p.bandRows) + GuideLayout.RULE <= area(360f, u) - GuideLayout.RULER * u)
    }

    @Test
    fun everyCanvasHeightLeavesWholeRowsAndTheBandBelowThem() {
        // sweep the heights a television can report: no partial row, and the band always starts at or
        // below the last whole row plus the rule
        for (canvas in 300..900 step 10) {
            val u = canvas / 540f
            for (stations in 0..8) {
                val p = GuideLayout.plan(area(canvas.toFloat(), u), channels = 12, stations = stations, u = u)
                val row = GuideLayout.ROW * u
                assertTrue("canvas $canvas stations $stations: no row", p.gridRows >= 1)
                if (p.bandRows > 0) {
                    val gridBottom = GuideLayout.RULER * u + p.gridRows * row
                    val bandTop = area(canvas.toFloat(), u) - band(u, p.bandRows)
                    assertTrue(
                        "canvas $canvas stations $stations: band at $bandTop overlaps a row ending at $gridBottom",
                        gridBottom + GuideLayout.RULE <= bandTop + 0.01f,
                    )
                } else {
                    // with no band the grid may use the whole area, still in whole rows
                    assertTrue(p.gridRows * row <= area(canvas.toFloat(), u) - GuideLayout.RULER * u + 0.01f)
                }
            }
        }
    }

    @Test
    fun oneStationGetsOneRowAndTheGridKeepsItsOwn() {
        val p = GuideLayout.plan(338f, channels = 7, stations = 1, u = 1f)
        assertEquals(1, p.bandRows)
        assertEquals(5, p.gridRows) // (338 - 24 - 70 - 2) / 46
        assertEquals(70.0, band(1f, 1).toDouble(), 0.01)
    }

    @Test
    fun aScreenTooShortForBothKeepsTheGridAndHidesTheBand() {
        // 96 dp of grid under the ruler is two rows; one band row plus its axis does not fit under them
        val p = GuideLayout.plan(120f, channels = 4, stations = 5, u = 1f)
        assertEquals(0, p.bandRows)
        assertEquals(2, p.gridRows)
    }

    @Test
    fun noMusicChannelsMeansNoBandAndTheGridTakesTheSpace() {
        val p = GuideLayout.plan(338f, channels = 7, stations = 0, u = 1f)
        assertEquals(0, p.bandRows)
        assertEquals(6, p.gridRows) // (338 - 24) / 46, whole rows only
    }

    @Test
    fun theGridNeverReservesRowsForChannelsItDoesNotHave() {
        val p = GuideLayout.plan(338f, channels = 2, stations = 0, u = 1f)
        assertEquals(2, p.gridRows)
    }

    @Test
    fun theBandShowsAWindowOfStationsThatFollowsTheCursor() {
        assertEquals(3, GuideLayout.MAX_BAND_ROWS)
        // nine stations, three rows: the window slides only when the cursor would leave it
        assertEquals(0, GuideLayout.stationWindow(3, 9, 0))
        assertEquals(0, GuideLayout.stationWindow(3, 9, 2))
        assertEquals(1, GuideLayout.stationWindow(3, 9, 3))
        assertEquals(6, GuideLayout.stationWindow(3, 9, 8))
        // fewer stations than rows never scrolls, and a cursor past the end is clamped
        assertEquals(0, GuideLayout.stationWindow(3, 2, 1))
        assertEquals(0, GuideLayout.stationWindow(3, 2, 9))
    }
}

