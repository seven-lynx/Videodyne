package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Where a pill over the picture is put, in pixels from the window's own edge.
 *
 * The phone window is drawn edge to edge (`MainActivity.kt:22`, `setDecorFitsSystemWindows(window, false)`),
 * so the status bar and a display cutout draw over the top of the picture. The Skip ads pill was placed
 * `padding(12.dp)` from the top end and nothing else, which is inside that furniture on a phone with a notch:
 * the control was drawn, pressable, and under the status bar. This is the arithmetic, with no Android type in
 * it so a JVM test can hold it.
 */
class PhoneInsetTest {

    @Test fun thePillClearsWhateverIsTallerTheStatusBarOrTheCutout() {
        // A status bar of 24 dp over a notch of 44 dp: the notch wins, and adding both would push the pill
        // a finger's width down the picture for nothing.
        assertEquals("a notch taller than the status bar sets the drop", 44 + 12, PhoneInset.top(24, 44, 12))
        assertEquals("a status bar taller than the notch sets the drop", 30 + 12, PhoneInset.top(30, 8, 12))
    }

    @Test fun aWindowWithNoFurnitureLeavesThePillWhereItWas() {
        assertEquals("no bar and no notch is the 12 dp the pane always used", 12, PhoneInset.top(0, 0, 12))
        assertEquals("nothing on the right edge, nothing to clear", 12, PhoneInset.end(0, 12))
    }

    @Test fun theEndEdgeClearsACutoutThatSitsOnItsSide() {
        // In landscape the cutout is beside the picture, not above it, and only the end edge moves.
        assertEquals("a cutout on the end edge moves the pill in", 12 + 40, PhoneInset.end(40, 12))
        assertEquals("a cutout on the end edge does not move the pill down", 12, PhoneInset.top(0, 0, 12))
    }
}
