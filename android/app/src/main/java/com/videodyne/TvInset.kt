package com.videodyne

/**
 * The television safe area: the margin every TV page keeps from the frame's edge (coordinator step 294).
 *
 * A set that overscans shows only the middle of the picture, and the guide drew its channel plate and
 * highlight bar from x=0, so a cropped set cut the numbers. Android's television layout guidance is a 5%
 * margin per side; the design frame is 960x540 dp, so the edge is 48 dp and the content 864 dp. The
 * screens are one column inside this inset (`Screens.kt`, `WbtvRoot`), and the player's preview hole
 * moves in with it. Pure, so the number is held by `TvInsetTest` with no device.
 */
object TvInset {

    /** Fraction of the frame's width kept clear on each side. */
    const val FRACTION = 0.05f

    /** The margin from each side edge, in dp, for a frame [widthDp] wide. */
    fun edge(widthDp: Float): Float = (widthDp * FRACTION).coerceAtLeast(0f)

    /** The width left between the two margins. */
    fun content(widthDp: Float): Float = (widthDp - 2f * edge(widthDp)).coerceAtLeast(0f)

    /**
     * The margin from the bottom edge, in dp, for a frame [heightDp] tall.
     *
     * The same 5% the sides keep, on the other axis: at 1080p that is 54 px, which is where the guide's last
     * channel row used to be cut in half by the frame's own edge (the 2026-12-29 Fire TV proof). A page that
     * fills everything above it therefore ends 54 px short of the bottom rather than on it.
     */
    fun height(heightDp: Float): Float = (heightDp * FRACTION).coerceAtLeast(0f)
}
