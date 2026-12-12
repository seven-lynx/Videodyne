package com.videodyne

/**
 * The one shelf the server never sends: the films this device keeps (`58-anod/b1`).
 *
 * A kept film is a file on the device with an index row beside it ([Download]), so the phone's Downloads tab
 * can draw it with the server off. The television draws the library from `/api/ondemand/rows`, which knows
 * nothing about this device's disk - so the shelf is composed here as the rail that answer would have
 * carried, and stands in front of the server's own.
 *
 * Its kind is a word of this app's own, because a rail's kind is what tells a surface what its tiles mean:
 * a kept shelf has no See all behind it and no hero to fill, and its tiles play a file rather than opening a
 * page. A film still arriving is a tile too - its bar is the bytes that have landed - because otherwise a
 * download started on the television would show nothing at all until the last byte landed.
 */
object KeptRail {
    /** The kind no answer carries, so a key can tell a shelf of this device's films from the server's. */
    const val KIND = "kept"

    /** What the shelf is called above its tiles. */
    const val TITLE = "On this device"

    /**
     * The shelf in the order the index holds it, or null while this device keeps nothing: an empty shelf is
     * not drawn at all, because the library's own sentences say more than a rail with no films in it.
     */
    fun rail(downloads: List<Download>, arrived: Map<Int, Long> = emptyMap()): Rail? {
        val rows = downloads.mapNotNull { row(it, arrived[it.item]) }
        if (rows.isEmpty()) return null
        return Rail(id = KIND, title = TITLE, kind = KIND, total = rows.size, items = rows)
    }

    /**
     * One tile, or nothing for a row that is neither here nor on its way.
     *
     * A kept film carries its place as the tile's `position` and `duration`, so the library's own bar says how
     * much of it has been watched; one still arriving carries the bytes that have landed instead, so the same
     * bar says how much of it has arrived. [line] is what the tile reads underneath, because no rail answer
     * carries a size.
     */
    fun row(d: Download, arrived: Long? = null): CatalogueRow? {
        if (d.item <= 0) return null
        val got = arrived ?: d.bytes
        if (!d.kept && d.note.isNotEmpty()) return null // a refusal: nothing to play and nothing to watch arrive
        val total = if (d.kept) d.duration else d.total.toDouble()
        val at = if (d.kept) d.position else got.toDouble()
        return CatalogueRow(
            key = "k${d.item}",
            kind = KIND,
            id = d.item,
            title = d.title,
            posterId = d.item, // the poster saved beside it, which [AppVm.artFor] finds by that id
            position = at.takeIf { it > 0 },
            duration = total.takeIf { it > 0 },
            note = line(d, got),
        )
    }

    /** The line under a kept tile: what it costs on this device, or how much of a transfer has arrived. */
    fun line(d: Download, got: Long): String = when {
        d.kept -> DownloadMath.sizeText(d.bytes) + " · kept on this device"
        d.total > 0 -> DownloadMath.sizeText(got) + " of " + DownloadMath.sizeText(d.total)
        else -> DownloadMath.sizeText(got) + " so far"
    }

    /** The kept film behind a tile, or null while it is still arriving: there is nothing here to play yet. */
    fun play(downloads: List<Download>, row: CatalogueRow): Download? =
        downloads.firstOrNull { it.item == row.id && it.kept }
}
