package com.videodyne

/**
 * The rows a track menu shows, and what a pick means to the server.
 *
 * A film's rows come from `GET /vod/:id/tracks`; a live channel's from the tracks Media3 reports for the
 * master it is playing, which now carries the server's `TYPE=SUBTITLES` renditions beside its audio ones
 * (`masterPlaylist`, `src/broadcaster.js`). Both are the same two columns to a viewer, so they are one model
 * here and the two screens draw one menu.
 *
 * Nothing in this file touches a player or a network: the list shape, the labels and the undo decision are
 * pure, so `LiveTracksTest` holds them without an emulator.
 */

/** One row a menu can show: the words, the language it will post, and whether it is the one in force. */
data class TrackRow(val label: String, val lang: String, val on: Boolean)

/** The two columns of one menu, and where the cursor is. `subs` starts with Off, the way a viewer thinks. */
data class TrackRows(
    val audio: List<TrackRow> = emptyList(),
    val subs: List<TrackRow> = emptyList(),
    val col: Int = 0, // 0 subtitles, 1 audio, as the film menu has always been
    val at: Int = 0, // the row the cursor is on in that column
) {
    val hasSubs: Boolean get() = subs.size > 1 // Off alone is nothing to choose
    val hasAudio: Boolean get() = audio.size > 1
    val empty: Boolean get() = !hasSubs && !hasAudio
}

object LiveTracks {
    /** What a key means to the track menu: open it, walk it, take a row, close it, or leave it alone. */
    enum class MenuAction { Open, Close, Up, Down, Left, Right, Take, Settings, Ignore }

    // The remote's own codes, as integers so this file needs no Android class: MENU 82, DPAD_UP 19, DOWN 20,
    // LEFT 21, RIGHT 22, ENTER 66, BACK 4, ESCAPE 111, INFO 85, BUTTON_Y 95, BUTTON_A 96, DPAD_CENTER 23,
    // NUMPAD_ENTER 160. SETTINGS 84 is not a track key: it opens the settings screen, on a channel as on a film.
    private const val MENU = 82
    private const val INFO = 85
    private const val Y = 95
    private const val UP = 19
    private const val DOWN = 20
    private const val LEFT = 21
    private const val RIGHT = 22
    private const val TAKE = 66

    /**
     * The menu's decision, from the key and the state: a live channel's info key opens it, an open menu owns
     * the arrows, every OK a remote sends and Back, and any other key is the picture's. The key a remote labels
     * Info is `KEYCODE_INFO` (85) on most of them and `BUTTON_Y` (95) on some, so all three open it; with no
     * channel `MENU` stays the settings key it has always been, and the other two are a film's own menu, which
     * the film's key handler takes before this table sees the press.
     */
    fun menuKey(code: Int, live: Boolean, open: Boolean): MenuAction {
        if (open) return when (code) {
            UP -> MenuAction.Up
            DOWN -> MenuAction.Down
            LEFT -> MenuAction.Left
            RIGHT -> MenuAction.Right
            23, 66, 96, 126, 160 -> MenuAction.Take // centre, enter, button A, media play, numpad enter
            4, 111, MENU, INFO, Y -> MenuAction.Close // back, escape, menu, the two info keys
            else -> MenuAction.Ignore
        }
        if (code == MENU) return if (live) MenuAction.Open else MenuAction.Settings
        if (code == INFO || code == Y) return if (live) MenuAction.Open else MenuAction.Ignore
        return MenuAction.Ignore
    }

    /** A row's own words: the title, then the language code, and never an empty cell. */
    fun label(title: String?, lang: String?, index: Int): String {
        val words = listOf(title, lang).filter { !it.isNullOrBlank() }.joinToString(" - ")
        return words.ifBlank { "Track ${index + 1}" }
    }

    /**
     * The subtitle column: Off first, then every track, Off marked when nothing is being drawn and a track
     * the player no longer has marking nothing at all - which reads as Off, because nothing is drawn.
     */
    fun subs(tracks: List<Pair<String?, String?>>, current: Int?): List<TrackRow> {
        val on = current?.takeIf { it >= 0 && it < tracks.size }
        return buildList {
            add(TrackRow("Off", "", on == null))
            tracks.forEachIndexed { i, (title, lang) -> add(TrackRow(label(title, lang, i), lang.orEmpty(), i == on)) }
        }
    }

    /** The audio column: the tracks the master lists, the one playing marked. */
    fun audio(tracks: List<Pair<String?, String?>>, current: Int?): List<TrackRow> {
        val on = current?.takeIf { it >= 0 && it < tracks.size }
        return tracks.mapIndexed { i, (title, lang) -> TrackRow(label(title, lang, i), lang.orEmpty(), i == on) }
    }

    /**
     * The body a pick posts: the language, or null for a row that names none - a switch that is heard and
     * stores nothing, because the server picks by language.
     */
    fun trackBody(lang: String?): String? = lang?.trim()?.takeIf { it.isNotEmpty() }

    /**
     * What undoing a pick owes the server, from the state the route answered: `post` puts back the language a
     * series already had, `delete` forgets the first choice this pick wrote, `none` for a film (nothing was
     * stored) and for a track with no language.
     */
    fun undo(saved: String, before: String?): Undo {
        if (trackBody(before) == null) return Undo.None
        return if (saved == "show") Undo.Post else Undo.Delete
    }

    enum class Undo { Post, Delete, None }

    /** The banner's line after a pick, in the words the film menu already uses. */
    fun says(row: TrackRow, saved: String): String =
        if (saved == "show") "Audio ${row.label} - saved for this series" else "Audio ${row.label} - for this program"

    /**
     * The menu a pick opens: both columns as a viewer reads them, and the cursor on the choice already in force.
     * Subtitles come first when the source carries any, because that is the list a film's menu opens on; a
     * program with none leaves the cursor on its audio, where there is something to take.
     */
    fun open(
        audio: List<Pair<String?, String?>>,
        audioOn: Int?,
        subs: List<Pair<String?, String?>>,
        subOn: Int?,
    ): TrackRows {
        val a = audio(audio, audioOn)
        val s = subs(subs, subOn)
        val rows = TrackRows(audio = a, subs = s)
        return when {
            rows.hasSubs -> rows.copy(col = 0, at = s.indexOfFirst { it.on }.coerceAtLeast(0))
            rows.hasAudio -> rows.copy(col = 1, at = a.indexOfFirst { it.on }.coerceAtLeast(0))
            else -> rows
        }
    }

    /** A take's meaning: the subtitle cell (0 is Off, then the tracks the menu was built from), or the audio row. */
    sealed class Choice {
        data class Sub(val cell: Int, val row: TrackRow) : Choice()
        data class Audio(val index: Int, val row: TrackRow) : Choice()
    }

    /** What one press did to an open menu: moved the cursor, took the row under it, or put the menu away. */
    sealed class Move {
        data class Held(val rows: TrackRows) : Move()
        data class Taken(val rows: TrackRows, val choice: Choice) : Move()
        object Closed : Move()
    }

    /**
     * One press on an open menu: the arrows stay inside the column they are in and stop at its last row, OK
     * takes the row under the cursor, and a take in a column with nothing in it is a press with no answer.
     */
    fun step(rows: TrackRows, action: MenuAction): Move = when (action) {
        MenuAction.Close -> Move.Closed
        MenuAction.Up -> Move.Held(slide(rows, -1))
        MenuAction.Down -> Move.Held(slide(rows, 1))
        MenuAction.Left -> Move.Held(turn(rows, 0))
        MenuAction.Right -> Move.Held(turn(rows, 1))
        MenuAction.Take -> choice(rows)?.let { Move.Taken(rows, it) } ?: Move.Held(rows)
        else -> Move.Held(rows)
    }

    /** The row under the cursor, or null when the column has nothing in it. */
    fun choice(rows: TrackRows): Choice? = if (rows.col == 0) {
        rows.subs.getOrNull(rows.at)?.let { Choice.Sub(rows.at, it) }
    } else {
        rows.audio.getOrNull(rows.at)?.let { Choice.Audio(rows.at, it) }
    }

    private fun size(rows: TrackRows, col: Int) = if (col == 0) rows.subs.size else rows.audio.size

    private fun slide(rows: TrackRows, dir: Int): TrackRows {
        val last = (size(rows, rows.col) - 1).coerceAtLeast(0)
        return rows.copy(at = (rows.at + dir).coerceIn(0, last))
    }

    private fun turn(rows: TrackRows, col: Int): TrackRows {
        val last = (size(rows, col) - 1).coerceAtLeast(0)
        return rows.copy(col = col, at = rows.at.coerceIn(0, last))
    }

    /**
     * What a take asks of the player, and nothing else: a JVM test fakes this and holds the choice, while the
     * one implementation (`AppVm`'s) is the only place a Media3 type is named. Off is `null`, not index 0.
     */
    fun apply(choice: Choice, sink: LiveAudioSink) {
        when (choice) {
            is Choice.Sub -> sink.chooseSubtitle(if (choice.cell <= 0) null else choice.cell - 1)
            is Choice.Audio -> sink.chooseAudio(choice.index)
        }
    }
}

/**
 * The thin edge a live menu needs from the player: play the audio rendition at [index], draw the subtitle
 * rendition at [index] or clear the choice with null. Media3 stays behind this line so the decision above is
 * held by a test with no player and no emulator.
 */
interface LiveAudioSink {
    fun chooseAudio(index: Int)
    fun chooseSubtitle(index: Int?)
}

/**
 * A live audio pick the banner offers to put back: the channel, the route's answer (`show` or `once`), the
 * language and the row that were playing, so the undo can restore both the picture and the stored choice.
 */
data class TrackUndo(val channel: Int, val saved: String, val before: String?, val beforeIndex: Int?)
