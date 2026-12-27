package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The track menu's rows and its undo, as a pure function: no player, no server, no emulator.
 *
 * The shape comes from the owner's ruling (2026-12-27): the info key opens an Audio list and a Subtitles
 * list for a live channel exactly as for a film, Off first on the subtitle side, the track in force marked,
 * and a pick of audio posts the language with an undo. Nothing here says "cycle".
 */
class LiveTracksTest {
    private val two = listOf<Pair<String?, String?>>("English" to "eng", "Spanish" to "spa")

    @Test
    fun `the subtitle column is Off and then every track, with the one in force marked`() {
        val rows = LiveTracks.subs(two, null)
        assertEquals(listOf("Off", "English - eng", "Spanish - spa"), rows.map { it.label })
        assertEquals(listOf(true, false, false), rows.map { it.on })

        val second = LiveTracks.subs(two, 1)
        assertEquals(listOf(false, false, true), second.map { it.on })
    }

    @Test
    fun `a subtitle index the player no longer has reads as Off`() {
        val rows = LiveTracks.subs(two, 5)
        assertEquals(listOf(true, false, false), rows.map { it.on })
    }

    @Test
    fun `an empty channel still offers Off on the subtitle side`() {
        val rows = LiveTracks.subs(emptyList(), null)
        assertEquals(1, rows.size)
        assertEquals("Off", rows[0].label)
        assertTrue(rows[0].on)
    }

    @Test
    fun `the audio column marks the track playing, and a channel with one track has nothing to choose`() {
        val rows = LiveTracks.audio(two, 0)
        assertEquals(listOf("English - eng", "Spanish - spa"), rows.map { it.label })
        assertEquals(listOf(true, false), rows.map { it.on })
        assertFalse(TrackRows(audio = LiveTracks.audio(listOf("Default" to "eng"), 0)).hasAudio)
        assertTrue(TrackRows(audio = rows).hasAudio)
    }

    @Test
    fun `a row with no title still names its language, and one with neither still has a name`() {
        assertEquals("spa", LiveTracks.label(null, "spa", 1))
        assertEquals("Track 2", LiveTracks.label(null, null, 1))
    }

    @Test
    fun `only a row with a language is something the server can store`() {
        assertEquals("spa", LiveTracks.trackBody("spa"))
        assertEquals("eng", LiveTracks.trackBody(" eng "))
        assertNull(LiveTracks.trackBody(""))
        assertNull(LiveTracks.trackBody(null))
    }

    @Test
    fun `undo puts back what the pick replaced, forgets what it wrote, and owes a film nothing`() {
        assertEquals(LiveTracks.Undo.Post, LiveTracks.undo("show", "eng"))
        assertEquals(LiveTracks.Undo.Delete, LiveTracks.undo("once", "eng"))
        assertEquals("a language the probe never wrote cannot go back", LiveTracks.Undo.None, LiveTracks.undo("show", null))
        assertEquals(LiveTracks.Undo.None, LiveTracks.undo("once", ""))
    }

    @Test
    fun `the pick's line names the track and where the choice went`() {
        val row = TrackRow("Spanish - spa", "spa", true)
        assertEquals("Audio Spanish - spa - saved for this series", LiveTracks.says(row, "show"))
        assertEquals("Audio Spanish - spa - for this program", LiveTracks.says(row, "once"))
    }

    @Test
    fun `the info key opens the track menu on a live channel and settings with no channel`() {
        assertEquals(LiveTracks.MenuAction.Open, LiveTracks.menuKey(82, live = true, open = false))
        assertEquals(LiveTracks.MenuAction.Settings, LiveTracks.menuKey(82, live = false, open = false))
        assertEquals(LiveTracks.MenuAction.Ignore, LiveTracks.menuKey(20, live = true, open = false))
    }

    @Test
    fun `an open menu owns the arrows, OK and Back, and the picture keeps the rest`() {
        assertEquals(LiveTracks.MenuAction.Up, LiveTracks.menuKey(19, live = true, open = true))
        assertEquals(LiveTracks.MenuAction.Down, LiveTracks.menuKey(20, live = true, open = true))
        assertEquals(LiveTracks.MenuAction.Left, LiveTracks.menuKey(21, live = true, open = true))
        assertEquals(LiveTracks.MenuAction.Right, LiveTracks.menuKey(22, live = true, open = true))
        assertEquals(LiveTracks.MenuAction.Take, LiveTracks.menuKey(66, live = true, open = true))
        assertEquals(LiveTracks.MenuAction.Close, LiveTracks.menuKey(4, live = true, open = true))
        assertEquals(LiveTracks.MenuAction.Close, LiveTracks.menuKey(82, live = true, open = true))
        assertEquals(LiveTracks.MenuAction.Ignore, LiveTracks.menuKey(85, live = true, open = true))
    }

    @Test
    fun `a menu with two columns of one row each has nothing to choose and is empty`() {
        val nothing = TrackRows(audio = LiveTracks.audio(listOf("Default" to "eng"), 0), subs = LiveTracks.subs(emptyList(), null))
        assertTrue(nothing.empty)
        val audioOnly = TrackRows(audio = LiveTracks.audio(two, 0))
        assertFalse(audioOnly.empty)
        assertTrue(audioOnly.hasAudio)
        assertFalse(audioOnly.hasSubs)
    }
}
