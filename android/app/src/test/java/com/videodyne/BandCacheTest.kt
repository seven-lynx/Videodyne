package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Test

/**
 * The station page's cache: one answer per (channel, window), shared by the paint and the key handler.
 *
 * `MusicPage` asks for a row's boxes in composition and `bandKey` asks again in the same tick, so the
 * cache has to give the second ask the first list rather than flattening and sorting the programmes
 * again. A moved window, a replaced programme map or another channel is a new answer, and the label a
 * box draws is formatted once per start rather than per box.
 */
class BandCacheTest {
    private val ch = Channel(id = 7, name = "Gold", number = 3, kind = "radio")
    private val other = Channel(id = 8, name = "Jazz", number = 4, kind = "radio")
    private val from = 1000.0
    private val to = from + MusicBand.BEFORE + MusicBand.AFTER

    // deliberately out of order: the cache sorts, so the answer is the order the page draws
    private val programmes = mapOf(
        7 to listOf(
            Programme(id = 71, item = 1, start = from + 600, end = from + 900, title = "Late"),
            Programme(id = 72, item = 2, start = from + 120, end = from + 420, title = "Early"),
        ),
        8 to listOf(Programme(id = 81, item = 3, start = from + 300, end = from + 900, title = "Set")),
    )

    private fun sortedOf(id: Int, at: Double = from, until: Double = to) =
        programmes[id].orEmpty().flatMap { MusicBand.cells(it, at, until) }.sortedBy { it.start }

    @Test
    fun theSecondAskIsTheFirstAnswer() {
        val cache = BandCache()
        val first = cache.cells(ch, programmes, from, to)
        val second = cache.cells(ch, programmes, from, to)

        assertSame("the second ask rebuilt the row", first, second)
        assertEquals("the row was built more than once", 1, cache.built)
        assertEquals("the cached cells are not the sorted answer", sortedOf(7), first)
    }

    @Test
    fun aMovedWindowIsANewAnswer() {
        val cache = BandCache()
        val first = cache.cells(ch, programmes, from, to)
        val later = cache.cells(ch, programmes, from + 60, to + 60)

        assertNotSame(first, later)
        assertEquals(2, cache.built)
        assertEquals(sortedOf(7, from + 60, to + 60), later)
    }

    @Test
    fun aNewProgrammeMapIsANewAnswer() {
        val cache = BandCache()
        cache.cells(ch, programmes, from, to)
        val replaced = programmes + (7 to listOf(Programme(id = 73, item = 4, start = from, end = to, title = "New")))
        val answer = cache.cells(ch, replaced, from, to)

        assertEquals(2, cache.built)
        assertEquals(listOf(73), answer.map { it.program })
    }

    @Test
    fun everyChannelInOneWindowIsBuiltOnce() {
        val cache = BandCache()
        val gold = cache.cells(ch, programmes, from, to)
        val jazz = cache.cells(other, programmes, from, to)
        val goldAgain = cache.cells(ch, programmes, from, to)

        assertSame(gold, goldAgain)
        assertEquals(2, cache.built)
        assertEquals(sortedOf(8), jazz)
    }

    @Test
    fun theLabelIsFormattedOncePerStart() {
        val cache = BandCache()
        val cells = cache.cells(ch, programmes, from, to)
        val sameStart = cells.first().copy(program = 999)

        assertEquals(cache.label(cells.first()), cache.label(sameStart))
    }
}
