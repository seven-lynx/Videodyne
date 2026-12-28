package com.videodyne

/**
 * Where a pill over the picture sits, in pixels from the window's own edge.
 *
 * The phone draws its window edge to edge (`setDecorFitsSystemWindows(window, false)`, phone/MainActivity.kt),
 * so the status bar and a display cutout draw over the top of the picture. A pill placed `padding(12.dp)` from
 * the top end is inside that furniture on a phone with a notch: drawn, pressable, and under the status bar.
 * This is the arithmetic, kept free of Android types so a JVM test can hold it.
 */
object PhoneInset {

    /**
     * The drop a control needs from the top edge: the taller of the status bar and a cutout above the picture,
     * plus the margin the pane has always used. Adding both would push a control a finger's width down for
     * nothing, and a window with neither leaves the margin exactly where it was.
     */
    fun top(statusBarPx: Int, cutoutPx: Int, basePx: Int): Int = basePx + maxOf(statusBarPx, cutoutPx)

    /**
     * The inset from the end edge: a cutout beside the picture, which is where it sits when the phone is on
     * its side, plus the same margin. It is counted apart from the top because a cutout is in one edge at a
     * time and a control moved for both would drift on a device that has only one.
     */
    fun end(cutoutPx: Int, basePx: Int): Int = basePx + cutoutPx
}
