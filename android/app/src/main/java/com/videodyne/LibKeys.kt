package com.videodyne

/**
 * The identities the TV library's lazy lists are keyed by.
 *
 * A shelf is known by the rail's own id, never by its position. `RailRow` owns its `rememberLazyListState()`,
 * and a list keyed by index hands a shelf the scroll position of whatever shelf held that index a moment
 * earlier - a download lands, a watchlist toggle moves a film, the screen changes, and the wrong row opens
 * half scrolled. A rail the server named nothing falls back to its position, so two unnamed shelves still
 * cannot share one key.
 *
 * The tiles have the same rule one level down: `CatalogueRow.key` is the catalogue's own identity for the row,
 * and a row that carries none answers what it is. The phone keys its lists inline (`PhoneLibrary.kt`); these
 * are the same rule, pulled out so a JVM test can hold it.
 */
object LibKeys {
    /** The key of the shelf at `index`: its rail's id, or its position when the rail carries none. */
    fun rail(index: Int, id: String): String = id.ifEmpty { "rail$index" }

    /** The key of one tile: the row's own key, or the kind and id it carries when there is none. */
    fun tile(row: CatalogueRow): String = row.key.ifEmpty { row.kind + ":" + row.id }
}
