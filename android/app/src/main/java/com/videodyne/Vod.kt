package com.videodyne

/**
 * One file from the library while it is on screen.
 *
 * A channel and a file keep two different clocks, and that difference is the whole of this file. A channel
 * is live: it has no length, its position counts from the live edge, and stopping it asks the server to
 * shut an encoder down (`POST /live/:id/stop`). A file has a length, is served either straight off the disk
 * (`GET /vod/:id/file`, which seeks with `Range`) or by a pipe that restarts at zero every time it is
 * re-spawned (`GET /vod/:id/stream?pos=`), and it reports its place to `POST /api/ondemand/progress` every
 * ten seconds so the same title resumes in the browser as well as here (`public/app.js:645-663`).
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

    /** The pipe, asked to begin at `pos` seconds into the file. */
    fun streamPath(item: Int, pos: Int): String = "/vod/$item/stream?pos=${pos.coerceAtLeast(0)}"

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
