package com.videodyne

/**
 * The station page's boxes, computed once per (channel, window) and shared by the paint and the key
 * handler (`159-android-perf/05`).
 *
 * `MusicPage` asks for each visible station's cells in composition, `AppVm.bandKey` asks again for the
 * row the cursor is on, and `MusicBand.cells` flattens, clips and sorts the programmes on every call.
 * The window moves once per five-second tick, so this keeps the answer until the window or the
 * programme map moves and rebuilds one channel's row at a time. The start label is formatted once per
 * start in the same window, because every box carried its own `Clock.hm` string.
 *
 * Read and written on Main only: the view model owns one, and both callers run in composition or in a
 * key handler.
 */
class BandCache {
    private var from = Double.NaN
    private var to = Double.NaN
    private var source: Map<Int, List<Programme>>? = null
    private val rows = HashMap<Int, List<BandCell>>()
    private val labels = HashMap<Double, String>()

    /** Rows built since the cache was created; a test reads it to prove the second ask costs nothing. */
    var built = 0
        private set

    fun cells(ch: Channel, programmes: Map<Int, List<Programme>>, from: Double, to: Double): List<BandCell> {
        if (from != this.from || to != this.to || source !== programmes) {
            this.from = from
            this.to = to
            source = programmes
            rows.clear()
            labels.clear()
        }
        rows[ch.id]?.let { return it }
        val list = programmes[ch.id].orEmpty()
            .flatMap { MusicBand.cells(it, from, to) }
            .sortedBy { it.start }
        built++
        rows[ch.id] = list
        return list
    }

    /** The start label a box draws, formatted once per start in this window. */
    fun label(cell: BandCell): String = labels.getOrPut(cell.start) { Clock.hm(cell.start) }
}
