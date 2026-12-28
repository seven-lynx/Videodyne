package com.videodyne

/** What a cursor move asks of the list around it. */
enum class ScrollMove {
    /** The target is already on screen: the list writes nothing. */
    NONE,

    /** The target is off screen and a key is held: put it there without a motion, so no repeat restarts one. */
    JUMP,

    /** The target is off screen and the key was one press: travel to it. */
    ANIMATE,
}

/**
 * What every list on the TV does when its cursor moves.
 *
 * Each surface follows its cursor from a `LaunchedEffect` keyed on the cursor, so with a held D-pad every
 * repeat cancels the animation in flight and starts a new one: the picture stutters forward instead of
 * travelling, and a rail the cursor is not on cancels and relaunches too. One rule, shared by the guide, the
 * filter strip, the library and the series page:
 *
 *  - a target already inside the visible window scrolls nothing;
 *  - a target outside it **jumps** while a key is repeating - there is then no animation for the next press
 *    to cancel;
 *  - a target outside it animates when the key was a single press, which is the motion a viewer asked for.
 *
 * `first` and `last` are the window the list has drawn, or -1 when it has not been laid out yet: a list that
 * has just appeared still follows its cursor, and answers the repeating question the same way.
 */
object ScrollRule {
    fun move(target: Int, first: Int, last: Int, count: Int, repeating: Boolean): ScrollMove {
        if (count <= 0) return ScrollMove.NONE
        val onScreen = first >= 0 && last >= first && target >= first && target <= last
        if (onScreen) return ScrollMove.NONE
        return if (repeating) ScrollMove.JUMP else ScrollMove.ANIMATE
    }
}
