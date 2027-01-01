package com.videodyne

/**
 * Where the Skip ads pill sits on a phone, as arithmetic.
 *
 * The owner's own case is portrait with the picture a small pane at the top of the screen and the guide
 * visible below it (`PlayerPane(full = false)`, a 16:9 box at the full width). The advert, and the pill,
 * can only be inside that pane - a pill drawn against the whole screen would land over the guide, and one
 * at the top-right would go under the status bar and the display cutout. So portrait places it at the
 * pane's own bottom-right corner, inside the pane's padding, whatever the pane's height; landscape full
 * screen places it at the screen's bottom-right, above the navigation bar and inside the safe area.
 *
 * Pure, in dp, in the phone's own layout direction - the caller reads the insets and the bounds, and the
 * composable applies the answer. Every input a test needs is a number, so the bounds below are pinned by
 * JVM tests rather than by looking at a screen.
 */
object SkipPlacement {

    /** The pill's height, and the floor a test checks: a finger's smallest target. */
    const val HEIGHT_DP = 48

    /** How far the pill is held off the pane's edges, inside the pane. */
    const val PANE_PAD_DP = 10

    /** How far the pill is held off the screen's safe edges in landscape. */
    const val EDGE_PAD_DP = 12

    /** A rectangle in dp, measured from the top-left of whatever box it is in. */
    data class Rect(val left: Float, val top: Float, val right: Float, val bottom: Float) {
        val width: Float get() = right - left
        val height: Float get() = bottom - top
    }

    /** The inset a display cutout takes at the top, and the status bar with it. */
    data class Insets(val top: Int = 0, val bottom: Int = 0, val end: Int = 0) {
        companion object {
            /** The strip a pill may never enter: the status bar and the cutout, whichever is taller. */
            const val TOP_GUARD_DP = 24
        }
    }

    /**
     * The pill's rectangle.
     *
     * @param portrait the window is taller than it is wide: the pane is the picture at the top
     * @param pane the picture's bounds in the window, dp; ignored in landscape, where the picture is the
     *   window
     * @param window the window's width and height in dp
     * @param insets the status bar, the cutout and the navigation bar, in dp
     */
    fun rect(portrait: Boolean, pane: Rect, window: Rect, insets: Insets): Rect {
        val w = 150f // a 48 dp pill's natural width at 15 sp: measured, and wide enough for "Ad break ending"
        if (portrait) {
            // inside the pane, its own padding in from its right and bottom edges - never below it, where
            // the guide is, and never above its top, where the status bar and the cutout are
            val left = (pane.right - PANE_PAD_DP - w).coerceAtLeast(pane.left + PANE_PAD_DP)
            val top = (pane.bottom - PANE_PAD_DP - HEIGHT_DP).coerceAtLeast(pane.top + PANE_PAD_DP)
            return Rect(left, top, left + w, top + HEIGHT_DP)
        }
        // landscape full screen: the bottom-right of the safe area, above the navigation bar
        val safeRight = window.right - insets.end
        val safeBottom = window.bottom - insets.bottom
        val left = (safeRight - EDGE_PAD_DP - w).coerceAtLeast(EDGE_PAD_DP.toFloat())
        val top = (safeBottom - EDGE_PAD_DP - HEIGHT_DP).coerceAtLeast(insets.top.toFloat())
        return Rect(left, top, left + w, top + HEIGHT_DP)
    }

    /** The strip a pill may never be drawn in: the status bar and the cutout. */
    fun topGuard(insets: Insets): Float = maxOf(insets.top.toFloat(), Insets.TOP_GUARD_DP.toFloat())
}
