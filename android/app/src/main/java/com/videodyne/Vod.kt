package com.videodyne

/**
 * One file from the library while it is on screen.
 *
 * A channel and a file keep two different clocks, and that difference is the whole of this file. A channel
 * is live: it has no length, its position counts from the live edge, and stopping it asks the server to
 * shut an encoder down (`POST /live/:id/stop`). A file has a length, is served either straight off the disk
 * (`GET /vod/:id/file`, which seeks with `Range`) or by a pipe that restarts at zero every time it is
 * re-spawned (`GET /vod/:id/stream?pos=`), and it reports its place to `POST /api/ondemand/progress` every
 * ten seconds so the same title resumes in the browser as well as here (`public/app.js:650-668`).
 *
 * So `base` is what separates the two rungs: a `direct` file plays from 00:00 and its own position is the
 * film's, while a `remux`/`transcode` pipe is asked to start at `pos` and then counts from zero - the film's
 * place is that offset plus the player's clock. Pure, with no player, no device and no server in it, so the
 * arithmetic is proven on the JVM - the seam [GuideNav], [Retry] and [Pairing] sit on.
 */
data class Vod(
    val item: Int,
    val title: String,
    val mode: String,
    val base: Double,
    val duration: Double,
)

/** One audio stream the probe found: `0:a:<index>` is the stream ffmpeg maps. */
@kotlinx.serialization.Serializable
data class Track(
    val index: Int = 0,
    val lang: String = "",
    val title: String = "",
    val codec: String = "",
    val default: Boolean = false,
    val forced: Boolean = false,
)

/** One subtitle a client can draw for itself: a sidecar file or an embedded text stream, both as WebVTT. */
@kotlinx.serialization.Serializable
data class SubTrack(
    val index: Int = 0,
    val source: String = "",
    val lang: String = "",
    val title: String = "",
    val codec: String = "",
    val url: String = "",
)

/** What `streams.select` would have chosen on its own, which is the pair the menu opens on. */
@kotlinx.serialization.Serializable
data class TrackDefaults(val audio: Int = 0, val sub: Int? = null)

/** `GET /vod/:id/tracks`: the file's audio and subtitle tracks, from the probe the verdict already paid for. */
@kotlinx.serialization.Serializable
data class Tracks(
    val id: Int = 0,
    val audio: List<Track> = emptyList(),
    val subs: List<SubTrack> = emptyList(),
    val defaults: TrackDefaults = TrackDefaults(),
)

/** The menu's choice: a 0-based audio stream and a 0-based index into [Tracks.subs], null for Off. */
data class TrackSel(val audio: Int = 0, val sub: Int? = null)

/** What survives one episode into the next: the tracks the choice was made against, the choice, and its rate. */
data class VodCarry(val tracks: Tracks?, val sel: TrackSel, val speed: Float = 1f)

object VodRules {
    /** Under this many seconds a stored place is the beginning, not a resume. */
    const val BACK = 5.0
    /** Seconds between two writes of a place, which is the web client's own cadence. */
    const val REPORT_EVERY = 10.0
    /** Of its length, the fraction past which a file counts as finished on the server. */
    const val DONE_AT = 0.95

    /** `direct` fetches the file itself; `remux` and `transcode` the stream. */
    fun direct(mode: String) = mode == "direct"

    /** The path of the rung this mode plays, with a pipe's start position. */
    fun path(item: Int, mode: String, pos: Int): String =
        if (direct(mode)) filePath(item) else streamPath(item, pos)

    /** The file itself, served straight off the disk. */
    fun filePath(item: Int): String = "/vod/$item/file"

    /** `GET /vod/:id/tracks`: the menu's two lists, asked before the file starts. */
    fun tracksPath(item: Int): String = "/vod/$item/tracks"

    /**
     * The pipe, asked to begin at `pos` seconds into the file. When a menu has chosen an audio stream, the
     * request names it; `noBurn` adds `subs=off`, which tells the server the client draws the subtitle
     * itself (`src/vod.js:start`), so a burned-in default cannot cover the chosen line.
     */
    fun streamPath(item: Int, pos: Int, audio: Int? = null, noBurn: Boolean = false): String {
        val q = mutableListOf("pos=${pos.coerceAtLeast(0)}")
        audio?.let { q += "audio=$it" }
        if (noBurn) q += "subs=off"
        return "/vod/$item/stream?" + q.joinToString("&")
    }

    /**
     * One subtitle track's address. A pipe restarts its clock at the resume point, so the cues are shifted
     * back by that offset - the same `?pos=` the web's `<track>` carries (`public/app.js:applySubTrack`).
     */
    fun subtitlePath(sub: SubTrack, base: Double): String {
        val at = if (base > 0) base.toInt() else 0
        if (at <= 0) return sub.url
        return sub.url + (if (sub.url.contains('?')) "&" else "?") + "pos=$at"
    }

    /** What the menu calls one audio stream: `Main · eng`, or `Track 2` when the file names nothing. */
    fun trackLabel(t: Track): String {
        val named = listOf(t.title, t.lang).filter { it.isNotBlank() }.joinToString(" · ")
        return named.ifBlank { "Track ${t.index + 1}" }
    }

    /**
     * What the menu calls one subtitle: its title and language, or its place in the list. A phone draws the
     * same rows a remote walks, so a subtitle is named by the same rule on both surfaces.
     */
    fun subLabel(s: SubTrack, at: Int): String =
        listOf(s.title, s.lang).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Track ${at + 1}" }

    /**
     * The menu's subtitle cell a choice sits on: **Off** is 0, then one cell per track.
     *
     * A remote moves a cursor across the cells and a thumb taps one, and both have to mean the same track, so
     * the arithmetic between a cell and a choice lives here rather than in either screen.
     */
    fun cellForSub(sub: Int?): Int = (sub ?: -1) + 1

    /** The choice a subtitle cell names: Off at 0, then the track, clamped onto the list the file has. */
    fun subForCell(cell: Int, count: Int): Int? = when {
        cell <= 0 || count <= 0 -> null
        else -> (cell - 1).coerceAtMost(count - 1)
    }

    /**
     * The choice carried into the next episode, matched by what the track is rather than by its index
     * (`public/ondemand.js:carryTracks`): a re-encode reorders streams, and the same index would then name a
     * different voice. A subtitle the next file does not carry reads as Off, never as the wrong line.
     */
    fun carryTracks(prev: Tracks?, sel: TrackSel, next: Tracks?): TrackSel {
        val audio = next?.audio.orEmpty()
        val was = prev?.audio?.getOrNull(sel.audio)
        var at = -1
        if (was != null) at = audio.indexOfFirst { it.lang == was.lang && it.title == was.title }
        val audioSel = if (at >= 0) at else if (audio.isEmpty()) 0 else sel.audio.coerceIn(0, audio.size - 1)
        var sub: Int? = null
        val wasSub = sel.sub?.let { prev?.subs?.getOrNull(it) }
        if (wasSub != null) {
            val hit = next?.subs.orEmpty().indexOfFirst { it.source == wasSub.source && it.lang == wasSub.lang && it.title == wasSub.title }
            if (hit >= 0) sub = hit
        }
        return TrackSel(audio = audioSel, sub = sub)
    }

    /** The seconds a film's own place is offset by, for a pipe that was asked to begin at `pos`. */
    fun base(mode: String, pos: Int): Double = if (direct(mode)) 0.0 else pos.coerceAtLeast(0).toDouble()

    /** Where the viewer is in the film, from the player's own clock and the offset it started at. */
    fun position(base: Double, playerMs: Long): Double =
        (base + playerMs.coerceAtLeast(0) / 1000.0).coerceAtLeast(0.0)

    /** Is a place due? A tick a second lands on ten, and nine writes nothing. */
    fun periodAt(position: Double, lastReported: Double): Boolean = position - lastReported >= REPORT_EVERY

    /** Past 95% of its length the server marks the file finished, which is the number it is sent. */
    fun done(position: Double, duration: Double): Boolean = duration > 0 && position >= duration * DONE_AT

    /**
     * Is this place worth offering to resume? A place under five seconds is the beginning, and one within
     * five seconds of the end is the end: resuming either is a stop dressed up as a button.
     */
    fun resumable(position: Double, duration: Double): Boolean =
        position >= BACK && !(duration > 0 && duration - position < BACK)

    /** Where a play starts: the place when there is one to resume, the beginning otherwise. */
    fun resumeAt(position: Double, duration: Double): Double =
        if (resumable(position, duration)) position else 0.0

    /** What the button says. */
    fun resumeLabel(position: Double, duration: Double): String =
        if (resumable(position, duration)) "Resume at " + clock(position) else "Play from beginning"

    /** How full a resume bar is -> 0..1, and 0 when nothing knows the length (`public/ondemand.js:96-100`). */
    fun fraction(position: Double, duration: Double): Double {
        if (!(duration > 0) || position <= 0) return 0.0
        return (position / duration).coerceIn(0.0, 1.0)
    }

    /** Seconds as `1:02:03` or `2:05`. Anything that is not a positive number is `0:00`, never `NaN`. */
    fun clock(seconds: Double): String {
        val s = if (seconds.isFinite() && seconds > 0) seconds.toLong() else 0L
        val h = s / 3600
        val m = (s % 3600) / 60
        val sec = s % 60
        val mm = if (h > 0) m.toString().padStart(2, '0') else m.toString()
        val hh = if (h > 0) "$h:" else ""
        return hh + mm + ":" + sec.toString().padStart(2, '0')
    }
}
