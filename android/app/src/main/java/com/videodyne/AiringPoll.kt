package com.videodyne

/**
 * When the phone asks the server whether a break on air may be cut.
 *
 * The pill is drawn from `canSkip` alone (`SkipPill.visible`), and the server answers that question from
 * its own schedule and the two advert switches (`src/skip.js`) - a client's clock can never put the pill
 * up, and a press cuts the break for everyone watching the channel. What this file decides is only when
 * the question is asked.
 *
 * The three-second loop keeps a long break current. It cannot start one: a tune, a resume after the app
 * was in the background, and a break that follows one just cut all leave the flag as stale as the last
 * answer, so a viewer who came back to a break that started while they were away saw the break and
 * nothing to press. Each of those asks at once, and the loop carries on from there.
 */
object AiringPoll {

    /** The loop's own cadence: the three seconds the web client polls at. */
    const val INTERVAL_MS = 3000L

    /** Why one question is being asked now, apart from the loop's next turn. */
    enum class Reason { TUNE, RESUME, AFTER_SKIP }

    /**
     * Whether the airing question makes sense at all: a channel on screen rather than a film, and an
     * address to ask. The same three conditions the loop reads before it asks
     * (`AppVm`, the airing loop), kept here so a caller cannot ask for a film's ads.
     */
    fun asks(channel: Boolean, film: Boolean, server: Boolean): Boolean = channel && !film && server

    /**
     * Whether this refresh is worth a request now. A question already in flight is not asked twice: a tune
     * that opens the screen and a foreground that follows it are one break, and two requests answer the
     * same thing - the second only racing the first into the flag.
     */
    fun due(reason: Reason, pending: Boolean): Boolean = !pending
}
