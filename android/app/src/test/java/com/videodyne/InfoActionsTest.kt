package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * What a sheet may offer (`58-anod/a4`): every action rests on an answer the server has already given, and a
 * title it cannot serve gets a sentence rather than a button that would 404. Pure, so it is held here.
 */
class InfoActionsTest {
    private val direct = Verdict(id = 7, mode = "direct", duration = 6000.0)

    @Test
    fun aPlayableFilmIsPlayedAndASeriesGoesToItsPage() {
        assertEquals(listOf(InfoAction.PLAY), InfoActions.actions(ItemDetail(id = 7, title = "Heat"), direct, null))
        assertEquals(
            listOf(InfoAction.PLAY, InfoAction.SERIES),
            InfoActions.actions(ItemDetail(id = 7, title = "Half Loop", showId = 9, kind = "episode"), direct, null),
        )
        assertNull(InfoActions.refusal(ItemDetail(id = 7, title = "Heat"), direct))
    }

    @Test
    fun aStoredPlaceAddsTheResumeBesideTheBeginning() {
        val place = Place(item = 7, position = 842.0, duration = 7260.0)
        assertEquals(listOf(InfoAction.PLAY, InfoAction.RESUME), InfoActions.actions(ItemDetail(id = 7), direct, place))
        // a place in the first few seconds is the beginning, so it adds nothing
        assertEquals(listOf(InfoAction.PLAY), InfoActions.actions(ItemDetail(id = 7), direct, Place(item = 7, position = 2.0, duration = 7260.0)))
    }

    // Keeping a film (`58-anod/a6`): the Download chip rests on the same `200` the play chip does, and it is
    // drawn only where the surface keeps films and this one is not already here - a second copy of a film on
    // the disk is not an action anyone wants.
    @Test
    fun aServableFilmCanBeKeptAndOneAlreadyKeptOffersNoSecondCopy() {
        assertEquals(
            listOf(InfoAction.PLAY, InfoAction.DOWNLOAD),
            InfoActions.actions(ItemDetail(id = 7, title = "Heat"), direct, null, kept = false),
        )
        assertEquals(listOf(InfoAction.PLAY), InfoActions.actions(ItemDetail(id = 7, title = "Heat"), direct, null, kept = true))
        // a surface that keeps nothing is offered nothing to keep
        assertEquals(listOf(InfoAction.PLAY), InfoActions.actions(ItemDetail(id = 7, title = "Heat"), direct, null))
        // and a title with no servable file has nothing to keep
        assertEquals(emptyList<InfoAction>(), InfoActions.actions(ItemDetail(id = 7), null, null, kept = false))
        assertEquals("Download", InfoActions.label(InfoAction.DOWNLOAD, null, direct))
    }

    @Test
    fun aFileWithNoVerdictOffersNoPlayAndSaysWhereItCanBeWatched() {
        val actions = InfoActions.actions(ItemDetail(id = 7, showId = 9, kind = "episode"), null, Place(item = 7, position = 300.0))
        assertEquals(listOf(InfoAction.SERIES), actions) // a Signature title still reaches its series
        assertEquals("A channel airs this one - watch it there.", InfoActions.refusal(ItemDetail(id = 7), null))
    }

    @Test
    fun aLiveOrClosedownRowOffersNothingAtAll() {
        assertEquals(emptyList<InfoAction>(), InfoActions.actions(null, direct, null))
        assertEquals(emptyList<InfoAction>(), InfoActions.actions(ItemDetail(id = 0), direct, null))
        assertNull(InfoActions.refusal(null, null))
        assertNull(InfoActions.refusal(ItemDetail(id = 0), null))
    }

    @Test
    fun theResumeActionNamesThePlaceItResumesFrom() {
        val place = Place(item = 7, position = 842.0, duration = 7260.0)
        assertEquals("Resume at 14:02", InfoActions.resumeLabel(place, direct))
        assertEquals(842.0, InfoActions.resumeAt(place, direct), 0.0)
        assertEquals("Play from beginning", InfoActions.resumeLabel(null, direct))
        assertEquals(0.0, InfoActions.resumeAt(null, direct), 0.0)
    }

    // The chip a thumb taps and the button a remote lands on are the same words: one rule, read twice.
    @Test
    fun everyChipSaysWhatTheButtonWould() {
        val place = Place(item = 7, position = 842.0, duration = 7260.0)
        assertEquals("Play from beginning", InfoActions.label(InfoAction.PLAY, place, direct))
        assertEquals("Resume at 14:02", InfoActions.label(InfoAction.RESUME, place, direct))
        assertEquals("Go to Series", InfoActions.label(InfoAction.SERIES, null, null))
        // a place not worth resuming makes the resume chip say where a play would start
        assertEquals("Play from beginning", InfoActions.label(InfoAction.RESUME, null, direct))
    }

    // Two sources, one sheet (`58-anod/a5`): a guide row brings its airing, a rail tile brings none, and both
    // answer the same readers, so a surface draws a title the same way whichever it was handed.
    @Test
    fun aSheetBuiltFromARailNamesTheRowAndDrawsNoAiring() {
        val detail = ItemDetail(
            id = 7, title = "Heat", plot = "A crew, a city.", year = 1995,
            actors = listOf(Actor("Al Pacino")), genres = listOf("Crime"), studios = listOf("Warner"),
        )
        val row = LibItem.of(CatalogueRow(id = 7, kind = "movie", title = "Heat", year = 1995), detail)
        val s = Sheet(row = row, detail = detail)
        assertEquals(7, s.item)
        assertEquals("Heat", s.title)
        assertEquals(1995, s.year ?: 0)
        assertEquals("A crew, a city.", s.plot)
        assertEquals(listOf("Al Pacino"), s.cast)
        assertEquals(listOf("Crime"), s.genres)
        assertNull(s.start)
        assertNull(s.end)
    }

    @Test
    fun aSheetOverAGuideRowKeepsItsAiringAndItsSubtitle() {
        val s = Sheet(
            programme = Programme(
                id = 3, item = 7, start = 7200.0, end = 9000.0,
                title = "Heat", subtitle = "The crew", season = 1, episode = 4,
            ),
        )
        assertEquals(7, s.item)
        assertEquals("Heat", s.title)
        assertEquals("S1E4 · The crew", s.sub)
        assertEquals(7200.0, s.start ?: 0.0, 0.0)
        assertEquals(9000.0, s.end ?: 0.0, 0.0)
        assertNull(s.row)
    }
}
