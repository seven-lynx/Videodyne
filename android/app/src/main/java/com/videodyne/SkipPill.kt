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
 */
object SkipPill {

    /**
     * @param canSkip the server's verdict for the channel being watched
     * @param onChannel a channel is on screen, not a film: a film's own transport is its control
     * @param covered the guide, or the settings screen, is over the picture
     */
    fun visible(canSkip: Boolean, onChannel: Boolean, covered: Boolean): Boolean = canSkip && onChannel && !covered

    /**
     * The line under the word, naming the key that presses it. Nothing under the picture holds Compose
     * focus on the TV yet (`MainActivity.dispatchKeyEvent` hands every key to `AppVm.onKey`), so the one
     * press is the held OK `playerKey` answers - and a bare OK would read as the short press, which
     * opens the guide.
     */
    fun hint(focusable: Boolean): String = if (focusable) "OK" else "hold OK"
}
