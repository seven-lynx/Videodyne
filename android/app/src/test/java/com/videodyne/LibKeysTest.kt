package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/**
 * The TV library's two lazy lists are keyed by [LibKeys], and the fault the key fixes is a *position*: a shelf
 * that is identified by its index inherits the scroll state of whatever shelf held that index before the list
 * changed. These cases hold the property the key has to have - identity is the row's own, not its place.
 */
class LibKeysTest {
    @Test fun aShelfIsKnownByItsIdAndNotItsPlace() {
        assertEquals("continue", LibKeys.rail(0, "continue"))
        // The same shelf one row lower after a refresh above it is still the same shelf.
        assertEquals(LibKeys.rail(0, "recent"), LibKeys.rail(1, "recent"))
    }

    @Test fun twoUnnamedShelvesStillGetTheirOwnKey() {
        assertEquals("rail0", LibKeys.rail(0, ""))
        assertNotEquals(LibKeys.rail(0, ""), LibKeys.rail(1, ""))
    }

    @Test fun aTileIsKnownByTheRowItHolds() {
        val row = CatalogueRow(key = "movie:12", kind = "movie", id = 12)
        assertEquals("movie:12", LibKeys.tile(row))
        // The same film drawn under another shelf, or with a fresh size line, is still that film's tile.
        assertEquals(LibKeys.tile(row), LibKeys.tile(row.copy(note = "4.1 GB")))
    }

    @Test fun aTileWithNoKeyFallsBackToWhatItIs() {
        val episode = CatalogueRow(kind = "episode", id = 31, showTitle = "Night Mail")
        assertEquals("episode:31", LibKeys.tile(episode))
        assertNotEquals(LibKeys.tile(episode), LibKeys.tile(episode.copy(id = 32)))
    }

    @Test fun keysInsideOneShelfAreUnique() {
        val rows = listOf(
            CatalogueRow(key = "movie:1", kind = "movie", id = 1),
            CatalogueRow(key = "movie:2", kind = "movie", id = 2),
            CatalogueRow(kind = "series", id = 7),
        )
        assertEquals(rows.size, rows.map { LibKeys.tile(it) }.toSet().size)
    }
}
