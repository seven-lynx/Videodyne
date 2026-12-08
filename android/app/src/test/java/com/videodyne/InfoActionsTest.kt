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
}
