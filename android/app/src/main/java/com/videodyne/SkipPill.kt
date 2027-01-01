package com.videodyne

/**
 * The Skip Ads pill: when it is drawn, and what it says about how it is pressed.
 *
 * The server owns the verdict (`src/skip.js`): a break airing, the master switch on, the channel's own
 * Ads switch on, and at least two seconds left. `canSkip` is that answer and the only thing that may
 * put the pill up - a client's clock cannot cut a programme, and a channel is one stream every viewer
 * shares, so the press cuts the break for all of them.
 *
 * What this rule adds is reach. The TV drew the pill inside the info banner, and the banner closes five
 * seconds after a key, so the control came and went while a break ran on. Nothing here takes a banner
 * window, in either direction: a pill a timeout can close is a pill a viewer cannot look for. What may
 * take it away is a screen covering the picture - the guide, or the settings.
 *
 * The third thing is the picture's own lag. `canSkip` turns false when the break has two seconds left on
 * the schedule, and every viewer is seconds behind the schedule - the hop, the HLS edge - so the last
 * stretch of each break shows an advert with the server's verdict already off it. Pressing there cannot
 * cut anything (`src/skip.js` answers 409, "this break is already ending"), but a control that vanishes
 * while the advert still plays teaches the viewer it is not there. So the pill stays, dimmed, while the
 * picture is still inside the break the answer named, and goes when the picture leaves it.
 */
object SkipPill {

    /** The server's `MIN_LEFT` plus the interval it is re-asked on: what the tail is worth showing for. */
    const val TAIL_MS = 45_000L

    /** 48 dp, the smallest target a finger is given. The pill is drawn at this height on every surface. */
    const val HEIGHT_DP = 48

    /** What the pill is at this moment. Nothing else draws it. */
    enum class State {
        /** The server says the break may be cut: the pill is up and a press cuts it. */
        ENABLED,

        /** The server has closed the break and the picture is still inside it: up, dimmed, a press says why. */
        ENDING,

        /** No break the viewer can see. */
        HIDDEN,
    }

    /**
     * The rule.
     *
     * @param canSkip the server's verdict for the channel being watched
     * @param onChannel a channel is on screen, not a film: a film's own transport is its control
     * @param covered the guide, or the settings screen, is over the picture
     * @param breakEndMs `end` of the break the last answer named, in the server's clock, or null when
     *   the answer named no break at all. A promo or an ident is not a break and never puts the pill up.
     * @param elapsedMs how old the answer is: the round trip, plus however long it has been on hand
     * @param behindSec how far the picture is behind the schedule (`AppVm.behindSec`)
     */
    fun state(
        canSkip: Boolean,
        onChannel: Boolean,
        covered: Boolean,
        breakEndMs: Long?,
        elapsedMs: Long,
        behindSec: Double,
    ): State {
        if (!onChannel || covered) return State.HIDDEN
        if (canSkip) return State.ENABLED
        if (breakEndMs == null) return State.HIDDEN
        // Where the viewer's own picture is, counted from the end the answer named: the answer was cut at
        // `breakEndMs` on the schedule, the picture there was `behindSec` behind, so the viewer's edge
        // reaches the end `behindSec` later - and `elapsedMs` has passed since.
        val left = behindSec * 1000 - elapsedMs
        // a guess, so it is bounded: a stale answer is not the picture
        return if (left > 0 && left <= TAIL_MS) State.ENDING else State.HIDDEN
    }

    /** Whether the pill is on the picture at all. */
    fun visible(state: State): Boolean = state != State.HIDDEN

    /**
     * The line under the word, naming the key that presses it. Nothing under the picture holds Compose
     * focus on the TV yet (`MainActivity.dispatchKeyEvent` hands every key to `AppVm.onKey`), so the one
     * press is the held OK `playerKey` answers - and a bare OK would read as the short press, which
     * opens the guide.
     */
    fun hint(focusable: Boolean): String = if (focusable) "OK" else "hold OK"

    /** What the pill says, by state. */
    fun label(state: State): String = when (state) {
        State.ENABLED -> "Skip ads"
        State.ENDING -> "Ad break ending"
        State.HIDDEN -> ""
    }

    /** What a press says when the server has already closed the break: the 409's own words, in the viewer's. */
    const val ENDING_PRESS = "This break is already ending"
}
