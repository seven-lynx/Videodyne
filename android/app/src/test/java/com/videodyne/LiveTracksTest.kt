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
    fun `the info key opens the menu on a channel, and no channel leaves it the settings key`() {
        assertEquals(LiveTracks.MenuAction.Open, LiveTracks.menuKey(85, live = true, open = false))
        assertEquals(LiveTracks.MenuAction.Open, LiveTracks.menuKey(95, live = true, open = false))
        // a film's info key is the file's own menu and is taken before this table ever sees the press
        assertEquals(LiveTracks.MenuAction.Ignore, LiveTracks.menuKey(85, live = false, open = false))
        assertEquals(LiveTracks.MenuAction.Ignore, LiveTracks.menuKey(95, live = false, open = false))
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
        assertEquals(LiveTracks.MenuAction.Ignore, LiveTracks.menuKey(84, live = true, open = true))
    }

    @Test
    fun `a live channel's menu opens on the choice in force, and on audio when there are no subtitles`() {
        val rows = LiveTracks.open(two, 1, listOf("English" to "eng"), null)
        assertEquals(0, rows.col)
        assertEquals(0, rows.at)
        assertEquals(listOf(true, false), rows.subs.map { it.on })

        val audioOnly = LiveTracks.open(two, 1, emptyList(), null)
        assertEquals("no subtitles leaves the cursor where a viewer can take something", 1, audioOnly.col)
        assertEquals(1, audioOnly.at)
        assertTrue(audioOnly.audio[1].on)
    }

    @Test
    fun `the arrows stay inside the column they are in`() {
        val rows = LiveTracks.open(two, 0, two, 1) // the subtitle in force is the second track, so cell 2
        assertEquals(2, rows.at)
        assertEquals(2, LiveTracks.step(rows, LiveTracks.MenuAction.Down).rows().at)
        assertEquals(1, LiveTracks.step(rows, LiveTracks.MenuAction.Up).rows().at)
        val audio = LiveTracks.step(rows, LiveTracks.MenuAction.Right).rows()
        assertEquals(1, audio.col)
        assertEquals("the row number carries across and stops at the last one", 1, audio.at)
        assertEquals(1, LiveTracks.step(audio, LiveTracks.MenuAction.Down).rows().at)
        assertEquals(1, LiveTracks.step(LiveTracks.step(audio, LiveTracks.MenuAction.Down).rows(), LiveTracks.MenuAction.Down).rows().at)
        val back = LiveTracks.step(audio, LiveTracks.MenuAction.Left).rows()
        assertEquals(0, back.col)
        assertEquals(1, back.at)
    }

    @Test
    fun `OK names the row the cursor is on, and a column with nothing to take holds`() {
        val subs = LiveTracks.open(two, 0, two, 1)
        val taken = LiveTracks.step(subs, LiveTracks.MenuAction.Take) as LiveTracks.Move.Taken
        assertEquals(LiveTracks.Choice.Sub(2, TrackRow("Spanish - spa", "spa", true)), taken.choice)

        val audio = LiveTracks.open(two, 1, emptyList(), null)
        val row = LiveTracks.step(audio, LiveTracks.MenuAction.Take) as LiveTracks.Move.Taken
        assertEquals(LiveTracks.Choice.Audio(1, TrackRow("Spanish - spa", "spa", true)), row.choice)

        val nothing = TrackRows(audio = emptyList(), subs = LiveTracks.subs(emptyList(), null)).copy(col = 1)
        assertTrue(LiveTracks.step(nothing, LiveTracks.MenuAction.Take) is LiveTracks.Move.Held)
    }

    @Test
    fun `taking a cell asks the player for Off or the rendition it names, and a row for its index`() {
        val sink = FakeSink()
        LiveTracks.apply(LiveTracks.Choice.Sub(0, TrackRow("Off", "", true)), sink)
        LiveTracks.apply(LiveTracks.Choice.Sub(2, TrackRow("Spanish - spa", "spa", false)), sink)
        LiveTracks.apply(LiveTracks.Choice.Audio(1, TrackRow("Spanish - spa", "spa", false)), sink)
        assertEquals(listOf(null, 1), sink.subs)
        assertEquals(listOf(1), sink.audio)
    }

    @Test
    fun `Back, the info key and the menu key itself all put an open menu away`() {
        for (code in listOf(4, 111, 82, 85, 95)) {
            assertEquals("key $code", LiveTracks.MenuAction.Close, LiveTracks.menuKey(code, live = true, open = true))
        }
        assertEquals(LiveTracks.Move.Closed, LiveTracks.step(TrackRows(), LiveTracks.MenuAction.Close))
    }

    @Test
    fun `every OK a remote can send is one take`() {
        for (code in listOf(23, 66, 96, 126, 160)) {
            assertEquals("key $code", LiveTracks.MenuAction.Take, LiveTracks.menuKey(code, live = true, open = true))
        }
    }

    private class FakeSink : LiveAudioSink {
        val subs = mutableListOf<Int?>()
        val audio = mutableListOf<Int>()
        override fun chooseAudio(index: Int) { audio += index }
        override fun chooseSubtitle(index: Int?) { subs += index }
    }

    /** The cursor a move left behind, for the tests that only ask where it landed. */
    private fun LiveTracks.Move.rows(): TrackRows = when (this) {
        is LiveTracks.Move.Held -> rows
        is LiveTracks.Move.Taken -> rows
        LiveTracks.Move.Closed -> error("closed")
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
