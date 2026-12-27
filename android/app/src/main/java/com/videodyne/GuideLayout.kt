package com.videodyne

/**
 * The guide's vertical arithmetic, in the 540 dp design units the television canvas is built from.
 *
 * The band sits under the grid, and the grid's own viewport must never reach into the band's rows: a
 * screen that left the band whatever the grid did not want cut the last channel row in half, and the
 * band's top edge read as an overlay. So the band's rows and its axis are reserved first, the ruler is
 * taken out of what remains, and the grid gets the whole rows that fit - never a fraction of one.
 * Everything here is pure, so the counts are a test rather than a screenshot.
 */
object GuideLayout {
    /** The time ruler above the grid. */
    const val RULER = 24f
    /** One channel row, and one station row on the band: the band keeps the grid's own rhythm. */
    const val ROW = 46f
    /** The band's axis, the height of the ruler it repeats. */
    const val BAND_HEAD = 24f
    /** The rule between the grid's last whole row and the band. */
    const val RULE = 2f
    /** The whole rows the grid keeps before the band gives one up. */
    const val MIN_GRID_ROWS = 3
    /** The station rows the band shows at once; past these the window follows the cursor. */
    const val MAX_BAND_ROWS = 3

    /** The band's whole height at [u]: its axis, then one row per station. */
    fun bandHeight(rows: Int, u: Float): Float = if (rows <= 0) 0f else (BAND_HEAD + ROW * rows) * u

    /**
     * How the guide's [area] dp divides: the band takes its axis and as many station rows as it has
     * stations for, the grid takes the whole rows left under the ruler, and the band gives rows back
     * one at a time until the grid still has [MIN_GRID_ROWS]. With no room for both the grid wins and
     * the band is hidden rather than drawn over a row.
     */
    fun plan(area: Float, channels: Int, stations: Int, u: Float): GuidePlan {
        val row = ROW * u
        fun capacity(bandRows: Int): Int {
            val free = area - RULER * u - if (bandRows > 0) bandHeight(bandRows, u) + RULE * u else 0f
            return if (free <= 0f) 0 else (free / row).toInt()
        }
        var band = stations.coerceIn(0, MAX_BAND_ROWS)
        while (band > 0 && capacity(band) < MIN_GRID_ROWS) band--
        val rows = capacity(band).coerceAtMost(channels.coerceAtLeast(0))
        return GuidePlan(rows, band)
    }

    /**
     * The first station the band shows, of [stations], in [rows] rows, with the cursor on [focus]: the
     * window slides only when the cursor would leave it, so the band keeps still while the viewer walks
     * its own stations.
     */
    fun stationWindow(rows: Int, stations: Int, focus: Int): Int {
        if (rows <= 0 || stations <= rows) return 0
        val f = focus.coerceIn(0, stations - 1)
        return (f - rows + 1).coerceIn(0, stations - rows)
    }
}

/** What the guide drew: whole channel rows on top, station rows below them. */
data class GuidePlan(val gridRows: Int, val bandRows: Int) {
    val bandVisible: Boolean get() = bandRows > 0
}
