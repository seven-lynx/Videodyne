package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Every list on the TV follows the cursor from a `LaunchedEffect` keyed on it, so a held D-pad cancels the
 * running scroll and starts another one. [ScrollRule] is the one answer to what a cursor move should do, and
 * these cases hold its three branches: a target already on screen moves nothing, one off screen jumps while
 * the key is held, and one off screen animates when it is a single press.
 */
class ScrollRuleTest {
    @Test fun aTargetAlreadyInTheWindowMovesNothing() {
        // A five-row window showing items 2..6: the cursor walking inside it is already visible.
        assertEquals(ScrollMove.NONE, ScrollRule.move(target = 3, first = 2, last = 6, count = 20, repeating = false))
        assertEquals(ScrollMove.NONE, ScrollRule.move(3, 2, 6, 20, repeating = true))
        assertEquals(ScrollMove.NONE, ScrollRule.move(2, 2, 6, 20, false))
        assertEquals(ScrollMove.NONE, ScrollRule.move(6, 2, 6, 20, false))
    }

    @Test fun aHeldKeyJumpsAndASinglePressAnimates() {
        assertEquals(ScrollMove.JUMP, ScrollRule.move(7, 2, 6, 20, repeating = true))
        assertEquals(ScrollMove.ANIMATE, ScrollRule.move(7, 2, 6, 20, repeating = false))
        assertEquals(ScrollMove.JUMP, ScrollRule.move(1, 2, 6, 20, repeating = true))
        assertEquals(ScrollMove.ANIMATE, ScrollRule.move(1, 2, 6, 20, repeating = false))
    }

    @Test fun aListThatHasNotBeenLaidOutStillFollowsTheCursor() {
        assertEquals(ScrollMove.ANIMATE, ScrollRule.move(4, first = -1, last = -1, count = 20, repeating = false))
        assertEquals(ScrollMove.JUMP, ScrollRule.move(4, first = -1, last = -1, count = 20, repeating = true))
    }

    @Test fun anEmptyListAsksForNothing() {
        assertEquals(ScrollMove.NONE, ScrollRule.move(0, -1, -1, count = 0, repeating = false))
        assertEquals(ScrollMove.NONE, ScrollRule.move(3, 0, 4, count = 0, repeating = true))
    }

    @Test fun aCursorPastTheEndIsStillOffScreen() {
        assertEquals(ScrollMove.ANIMATE, ScrollRule.move(99, 2, 6, 20, repeating = false))
    }

    @Test fun aHoldAcrossAWindowMovesOncePerScreenful() {
        // The cursor walks down a 40-row list with a five-row window; only the moves past the window ask for a
        // scroll, which is the motion a viewer sees instead of one restart per press.
        var first = 0
        var last = 4
        val moves = (0..9).map { target ->
            val move = ScrollRule.move(target, first, last, count = 40, repeating = true)
            if (move != ScrollMove.NONE) { first = target; last = target + 4 }
            move
        }
        assertEquals(ScrollMove.NONE, moves[0])
        assertEquals(ScrollMove.NONE, moves[4])
        assertEquals(ScrollMove.JUMP, moves[5])
        assertEquals(1, moves.count { it == ScrollMove.JUMP })
    }
}
