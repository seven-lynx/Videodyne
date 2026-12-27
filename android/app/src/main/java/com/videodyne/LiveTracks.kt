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
    // LEFT 21, RIGHT 22, ENTER 66, BACK 4, ESCAPE 111.
    private const val MENU = 82
    private const val UP = 19
    private const val DOWN = 20
    private const val LEFT = 21
    private const val RIGHT = 22
    private const val TAKE = 66

    /**
     * The menu's decision, from the key and the state: a live channel's info key opens it, an open menu owns
     * the arrows and OK, and any other key is the picture's. With no channel the info key stays the settings
     * key it has always been.
     */
    fun menuKey(code: Int, live: Boolean, open: Boolean): MenuAction {
        if (open) return when (code) {
            UP -> MenuAction.Up
            DOWN -> MenuAction.Down
            LEFT -> MenuAction.Left
            RIGHT -> MenuAction.Right
            TAKE -> MenuAction.Take
            4, 111, MENU -> MenuAction.Close
            else -> MenuAction.Ignore
        }
        if (code != MENU) return MenuAction.Ignore
        return if (live) MenuAction.Open else MenuAction.Settings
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
}
