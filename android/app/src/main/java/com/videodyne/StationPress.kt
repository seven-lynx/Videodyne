package com.videodyne

/**
 * What OK means on the station page (coordinator step 293).
 *
 * The Music Videos and Radio chips draw the station page, where the cursor sits on a station row and on
 * one of its track boxes. A short press is the key that tunes a channel everywhere else - the grid tunes
 * the row under the cursor - so here it tunes the station under the cursor; a held press opens the card
 * for the track, the same short/hold split the guide grid uses. Before this, every press opened the card,
 * and a music track has no servable file (`src/vod.js` refuses a `yt:` path), so the card could only
 * refuse and the press did nothing.
 *
 * Pure, so the rule is held by a JVM test with no device: `StationPressTest`.
 */
object StationPress {

    enum class Action { NONE, TUNE, CARD }

    /** [held] is a repeat key; [stations] is how many rows the page has. */
    fun ok(held: Boolean, stations: Int): Action = when {
        stations <= 0 -> Action.NONE
        held -> Action.CARD
        else -> Action.TUNE
    }
}
