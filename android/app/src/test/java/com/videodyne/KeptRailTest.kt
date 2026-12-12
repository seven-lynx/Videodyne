package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The shelf a television draws from its own disk (`58-anod/b1`): what a kept film is called there, what the
 * bar under it says, and what a tile does while its film is still arriving. Pure, so the rules are proven
 * with no server, no device and nothing written to a disk.
 */
class KeptRailTest {

    private fun kept(item: Int = 7, title: String = "Heat") = Download(
        item = item, title = title, total = 1024, bytes = 1024, duration = 7260.0, position = 842.0,
        file = "$item.mp4", poster = "$item.img",
    )

    @Test
    fun aDeviceThatKeepsNothingHasNoShelf() {
        assertNull(KeptRail.rail(emptyList()))
    }

    // The tile is drawn by the library's own composables, so it has to be a row they already understand: a
    // poster id, a place for the bar, and the size where a year would go on anything the server sent.
    @Test
    fun aKeptFilmIsATileThatSaysItsSizeAndItsPlace() {
        val rail = KeptRail.rail(listOf(kept()))
        assertNotNull(rail)
        val shelf = rail!!
        assertEquals(KeptRail.KIND, shelf.kind)
        assertEquals(KeptRail.TITLE, shelf.title)
        assertEquals(1, shelf.total)
        val tile = shelf.items.single()
        assertEquals(7, tile.id)
        assertEquals("Heat", tile.title)
        assertEquals(KeptRail.KIND, tile.kind)
        assertEquals(7, tile.posterId ?: 0)                      // the art is the poster saved beside it
        assertEquals(842.0, tile.position ?: 0.0, 0.0)           // the library's bar says how much has been watched
        assertEquals(7260.0, tile.duration ?: 0.0, 0.0)
        assertEquals("1 KB · kept on this device", tile.note)
    }

    // A download started on the television shows nothing at all until its last byte lands, unless the tile
    // is there with its bar on the bytes - which is why the same two fields carry a transfer's progress.
    @Test
    fun aFilmStillArrivingIsATileWhoseBarIsTheBytes() {
        val arriving = Download(item = 9, title = "Half Loop", total = 2048, bytes = 1024) // no file yet
        val tile = KeptRail.row(arriving)
        assertNotNull(tile)
        assertEquals(1024.0, tile!!.position ?: 0.0, 0.0)
        assertEquals(2048.0, tile.duration ?: 0.0, 0.0)
        assertEquals("1 KB of 2 KB", tile.note)
        assertNull(KeptRail.play(listOf(arriving), tile))        // there is nothing on the device to play yet
    }

    // A refusal is a sentence on a phone's list because a phone has no toast to lose it in. A tile that cannot
    // play is a dead key on a television, and the failure was already said once when it happened.
    @Test
    fun aRefusedRowIsNotATile() {
        val refused = Download(item = 11, title = "Big Film", total = 900, note = "It needs 900 KB.")
        assertNull(KeptRail.row(refused))
        assertNull(KeptRail.rail(listOf(refused)))
    }

    @Test
    fun aTilePlaysTheFilmBehindItAndNothingWhenTheFileHasGone() {
        val here = kept()
        val tile = KeptRail.row(here)!!
        assertEquals(here, KeptRail.play(listOf(here), tile))
        // the store drops a row whose file has gone, so a tile left from before finds nothing to play
        assertNull(KeptRail.play(listOf(here.copy(file = "")), tile))
    }
}
