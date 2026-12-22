package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Keeping a film is arithmetic before it is a socket (`58-anod/a6`): whether the file fits, what byte a
 * half file asks for, whether the answer continued that half file, and what the index reads back as. All
 * of it is held here, so the segment's rules are proven with no server, no device and no partial download.
 */
class DownloadMathTest {

    @Test
    fun aFileThatDoesNotFitInTheFreeSpaceIsRefused() {
        assertTrue(DownloadMath.fits(4_000_000_000, 4_000_000_000))    // exactly the room it needs is enough
        assertFalse(DownloadMath.fits(4_000_000_001, 4_000_000_000))
        assertFalse(DownloadMath.fits(0, 1_000))                       // a file of no length is not one to keep
        assertFalse(DownloadMath.fits(1_000, 0))                       // a device that cannot say what is free keeps nothing
    }

    @Test
    fun aHalfFileAsksForTheRestOfIt() {
        assertEquals("bytes=512-", DownloadMath.resumeFrom(512, 1024))
        assertNull(DownloadMath.resumeFrom(0, 1024))                   // nothing has arrived: ask for all of it
        assertNull(DownloadMath.resumeFrom(1024, 1024))                // the part is already the whole file
        assertEquals("bytes=512-", DownloadMath.resumeFrom(512, 0))    // a length the server never did say
    }

    // A part is only appended to when the answer really is the rest of the file: a proxy that drops the
    // Range answers 200 with all of it, and writing that on top of a half file is a film that breaks.
    @Test
    fun anAnswerThatIgnoredTheRangeThrowsThePartAway() {
        assertTrue(DownloadMath.restart(512, 200, null))
        assertTrue(DownloadMath.restart(512, 206, "bytes 0-1023/1024"))
        assertTrue(DownloadMath.restart(512, 206, null))
        assertFalse(DownloadMath.restart(512, 206, "bytes 512-1023/1024"))
        assertFalse(DownloadMath.restart(0, 200, null))                // there is no part to throw away
    }

    @Test
    fun aBarIsTheShareOfTheFileThatHasArrived() {
        assertEquals(0.5f, DownloadMath.progress(512, 1024), 0.0f)
        assertEquals(0f, DownloadMath.progress(512, 0), 0.0f)           // no length yet
        assertEquals(0f, DownloadMath.progress(0, 1024), 0.0f)
        assertEquals(1f, DownloadMath.progress(2048, 1024), 0.0f)       // a server that said too little
    }

    @Test
    fun aKeptFilmIsNamedAfterItsItemAndItsType() {
        assertEquals(".mp4", DownloadMath.ext("video/mp4"))
        assertEquals(".mkv", DownloadMath.ext("video/x-matroska; charset=binary"))
        assertEquals(".bin", DownloadMath.ext(null))
        assertEquals(".bin", DownloadMath.ext("application/octet-stream"))
        assertEquals("7.mp4", DownloadMath.name(7, DownloadMath.ext("video/mp4")))
    }

    @Test
    fun aSizeIsSaidInTheUnitsAPersonReads() {
        assertEquals("0 B", DownloadMath.sizeText(0))
        assertEquals("640 B", DownloadMath.sizeText(640))
        assertEquals("1 KB", DownloadMath.sizeText(1024))
        assertEquals("1.5 KB", DownloadMath.sizeText(1536))
        assertEquals("1.5 GB", DownloadMath.sizeText(1_610_612_736))
    }

    // The index is the record of what a device keeps, so it has to read back exactly what it wrote -
    // including the sentence a refusal left, which is the only place a phone can say it (`58-anod/a6`).
    @Test
    fun theIndexReadsBackWhatItWrote() {
        val kept = listOf(
            Download(item = 7, title = "Heat", total = 1024, bytes = 1024, duration = 7260.0, file = "7.mp4", poster = "7.img"),
            Download(item = 9, title = "Half Loop", total = 2048, bytes = 1024, position = 842.0, note = "It needs 2 KB."),
        )
        assertEquals(kept, DownloadMath.decode(DownloadMath.encode(kept)))
    }

    @Test
    fun anIndexThatIsNotThereReadsAsNothingKept() {
        assertEquals(emptyList<Download>(), DownloadMath.decode(null))
        assertEquals(emptyList<Download>(), DownloadMath.decode(""))
        assertEquals(emptyList<Download>(), DownloadMath.decode("{ half a fi"))   // a write a kill cut short
    }

    // #261: a kept film's place is written back to the index as it plays, so it resumes with the server off
    @Test
    fun aKeptFilmsPlaceMovesInTheIndexAndReadsBack() {
        val kept = Download(item = 7, title = "Heat", total = 1024, bytes = 1024, duration = 7260.0, file = "7.mp4", position = 10.0)
        val arriving = Download(item = 9, title = "Half Loop", total = 2048, bytes = 1024, position = 4.0)
        val moved = DownloadMath.remember(listOf(kept, arriving), 7, 842.0)
        assertEquals(kept.copy(position = 842.0), moved.first { it.item == 7 })
        assertEquals("a row still arriving does not move", arriving, moved.first { it.item == 9 })
        assertEquals("the index reads the new place back", moved, DownloadMath.decode(DownloadMath.encode(moved)))
        assertEquals("the same place twice is one row", moved, DownloadMath.remember(moved, 7, 842.0))
        assertEquals("an item this device does not keep is not added", moved, DownloadMath.remember(moved, 55, 3.0))
    }
}
