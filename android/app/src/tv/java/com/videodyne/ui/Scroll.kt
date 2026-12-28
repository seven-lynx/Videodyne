package com.videodyne.ui

import androidx.compose.foundation.lazy.LazyListState
import com.videodyne.ScrollMove
import com.videodyne.ScrollRule

/**
 * The window a lazy list has drawn: the first item's index and the last one wholly inside the viewport, or
 * (-1, -1) before the first layout.
 *
 * `lastOrNull { }` rather than `last { }`: with no fully visible row - mid-layout, or a viewport smaller than
 * one row - `last { }` throws on an empty list and that would be a crash on the first frame.
 */
fun LazyListState.visibleWindow(): Pair<Int, Int> {
    val vis = layoutInfo.visibleItemsInfo
    if (vis.isEmpty()) return -1 to -1
    val last = vis.lastOrNull { it.offset + it.size <= layoutInfo.viewportEndOffset + 2 }?.index ?: -1
    return vis.first().index to last
}

/**
 * Follows the cursor by [ScrollRule]: nothing when it is on screen, a jump while the key is held, an animation
 * for a single press. Every cursor-keyed scroll on the TV goes through here, so no surface restarts an
 * animation per repeat and none of them disagrees with another.
 *
 * `at` is the item to put there, for a list that shows its cursor with a screenful of rows above it (the guide
 * keeps one page of lead); a list that simply centres its cursor leaves it out.
 */
suspend fun LazyListState.followCursor(cursor: Int, count: Int, repeating: Boolean, at: Int = cursor) {
    if (count <= 0) return
    val (first, last) = visibleWindow()
    val to = at.coerceIn(0, count - 1)
    when (ScrollRule.move(cursor, first, last, count, repeating)) {
        ScrollMove.JUMP -> runCatching { scrollToItem(to) }
        ScrollMove.ANIMATE -> runCatching { animateScrollToItem(to) }
        ScrollMove.NONE -> Unit
    }
}
