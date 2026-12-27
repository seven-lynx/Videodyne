package com.videodyne

/**
 * What the phone's gestures mean.
 *
 * Back answers the phone's one hardware key, where the TV app answers Back itself on the remote
 * (`AppVm.playerKey`), where it asks twice before the activity closes. The phone has no remote, so Back
 * is the only way out and the order matters: collapse a fullscreen player first, then leave the channel,
 * then step out of a library page, then leave the library or the downloads tab, and only then let Android
 * close the app. A landscape window is the whole screen already, so it has nothing to collapse and Back
 * there leaves the channel first.
 *
 * A fullscreen player also answers a vertical swipe: with no channel key on a thumb, an up drag steps to
 * the next channel and a down drag to the previous one, the same rule the TV's up and down keys use. The
 * rules are values rather than a lambda inside the composable, so a unit test reaches them with no
 * device and no player.
 */
object PhoneNav {

    enum class Back { NONE, COLLAPSE, STOP, PAGE, TAB }

    /** Which way a vertical swipe turns the channel. */
    enum class Flip { NONE, NEXT, PREV }

    /** What a guide page draws: a station chip its own rows, every other chip the channel rows. */
    enum class Rows { CHANNELS, STATIONS }

    fun rows(stationPage: Boolean): Rows = if (stationPage) Rows.STATIONS else Rows.CHANNELS

    /**
     * [dy] is the drag's accumulated travel in pixels, positive downward as Compose reports it, and
     * [threshold] is the shortest drag that counts as a swipe: an upward drag (`dy <= -threshold`) is
     * `NEXT`, a downward drag (`dy >= threshold`) is `PREV`, and anything shorter is `NONE`.
     */
    fun flip(dy: Float, threshold: Float): Flip = when {
        dy <= -threshold -> Flip.NEXT
        dy >= threshold -> Flip.PREV
        else -> Flip.NONE
    }

    /**
     * The channel one step away from [index] in a list of [size] channels, wrapping at both ends.
     *
     * It is the TV's own `wrap` in `AppVm`, including the empty-list guard, and it keeps the same answer
     * when the player's channel is not in the filtered list ([index] is -1): up lands on the first
     * channel and down on the last. [delta] is +1 for `NEXT` and -1 for `PREV`.
     */
    fun step(index: Int, size: Int, delta: Int): Int {
        if (size <= 0) return 0
        if (index < 0) return if (delta >= 0) 0 else size - 1
        return ((index + delta) % size + size) % size
    }

    /**
     * [page] is the library's page while the Library tab is up, and null while it is not: `PAGE` steps back
     * inside the library, `TAB` steps out of it, so the bottom bar is not the only way out of the tab.
     * [downloads] is the Downloads tab, which keeps no page of its own: one press leaves it (`58-anod/a6`).
     */
    fun back(
        playing: Boolean,
        expanded: Boolean,
        landscape: Boolean,
        page: LibView? = null,
        downloads: Boolean = false,
    ): Back = when {
        expanded && !landscape -> Back.COLLAPSE
        playing -> Back.STOP
        downloads -> Back.TAB
        page == null -> Back.NONE
        page == LibView.RAILS -> Back.TAB
        else -> Back.PAGE
    }
}
