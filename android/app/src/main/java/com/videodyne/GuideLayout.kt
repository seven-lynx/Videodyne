package com.videodyne

import kotlin.math.roundToInt

/**
 * The guide's vertical arithmetic, in the 540 dp design units the television canvas is built from.
 *
 * A television page is rows and nothing else: the grid gets every row that fits below the ruler, each row
 * stretched so the last one ends at the bottom edge - no band under it, no dead gap, no row cut in half.
 * A station page is the music band's own arithmetic: a 24 dp axis and 46 dp rows at 24 px a minute.
 * Everything here is pure, so the counts are a test rather than a screenshot.
 */
object GuideLayout {
    /** The time ruler above the grid, and the axis above a station page. */
    const val RULER = 24f
    const val MUSIC_HEAD = RULER
    /** One channel row, and one station row: the two pages keep the same rhythm. */
    const val ROW = 46f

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
