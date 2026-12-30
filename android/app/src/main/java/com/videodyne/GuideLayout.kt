package com.videodyne

import kotlin.math.roundToInt

/**
 * The guide's vertical arithmetic, in the 540 dp design units the television canvas is built from.
 *
 * A television page is rows and nothing else: the grid gets every row that fits below the ruler, each row
 * stretched so the last one ends at the page's own bottom - no band under it, no dead gap, no row cut in half.
 * The page's bottom is the safe area's, not the frame's: `WbtvRoot` pads it by `TvInset.height` (5% of the
 * height, 54 px at 1080p), so the last row clears the edge a set that overscans would cut.
 * A station page is the music band's own arithmetic: a 24 dp axis and 46 dp rows at 24 px a minute.
 * Everything here is pure, so the counts are a test rather than a screenshot.
 */
object GuideLayout {
    /** The time ruler above the grid, and the axis above a station page. */
    const val RULER = 24f
    const val MUSIC_HEAD = RULER
    /** One channel row, and one station row: the two pages keep the same rhythm. */
    const val ROW = 46f

    // A cell's two lines. Both carry their own line height because the material type scale would give a 12.5 sp
    // run of text a 24 sp line: two of those are 48 dp in a row the plan draws at about 45 dp, and the episode
    // line was sliced by the cell's bottom edge (the 2026-12-29 Fire TV proof). 14 + 13 + the 2 dp the column
    // starts with is 29 dp, so both lines fit in every row the plan can produce - and in the band's fixed
    // 46 dp row, which is the same two lines at a height the plan does not choose (the 2026-12-30 proof cut
    // the music page's selected and live boxes, which were the two literals without these heights).
    const val CELL_TITLE = 12.5f
    const val CELL_TITLE_LINE = 14f
    const val CELL_SUB = 10.5f
    const val CELL_SUB_LINE = 13f
    /** The top padding the cell's column starts with, and the gap above and below a cell inside its row. */
    const val CELL_PAD = 2f
    const val CELL_Y = 2f

    /** The height a cell's two lines need at scale [u]: the title, then the episode line under it. */
    fun cellLines(u: Float): Float = (CELL_PAD + CELL_TITLE_LINE + CELL_SUB_LINE) * u

    /** Whether a [rowH]-tall row leaves room for both of a cell's lines at scale [u]. */
    fun cellFits(rowH: Float, u: Float): Boolean = cellLines(u) <= rowH - 2f * CELL_Y * u

    /**
     * How a television page divides [area]: the area under the ruler, filled by whole rows. The row count
     * is the nearest whole number to the design row height and at most the channels there are; the height
     * handed back is the area divided by that count, so the last row touches the bottom edge.
     */
    fun plan(area: Float, channels: Int, u: Float): GuidePlan {
        val free = (area - RULER * u).coerceAtLeast(0f)
        if (free <= 0f || channels <= 0) return GuidePlan(0, 0f)
        val rows = (free / (ROW * u)).roundToInt().coerceIn(1, channels)
        return GuidePlan(rows, free / rows)
    }

    /** The station rows a music page shows at once, under its axis. */
    fun musicRows(area: Float, u: Float): Int {
        val free = (area - MUSIC_HEAD * u).coerceAtLeast(0f)
        return (free / (ROW * u)).toInt().coerceAtLeast(0)
    }

    /**
     * The first station a page shows, of [stations], in [rows] rows, with the cursor on [focus]: the
     * window slides only when the cursor would leave it, so the page keeps still while the viewer walks
     * its own stations.
     */
    fun stationWindow(rows: Int, stations: Int, focus: Int): Int {
        if (rows <= 0 || stations <= rows) return 0
        val f = focus.coerceIn(0, stations - 1)
        return (f - rows + 1).coerceIn(0, stations - rows)
    }
}

/** What a television page drew: the whole rows, and the height each one takes to fill the area. */
data class GuidePlan(val gridRows: Int, val rowH: Float) {
    val visible: Boolean get() = gridRows > 0
}
