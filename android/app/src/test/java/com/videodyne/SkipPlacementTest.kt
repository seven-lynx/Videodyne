package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The owner's phone case: portrait, the picture a small pane at the top of the screen, the guide below.
 * The pill has to be inside that pane - over the guide it is not the advert's control any more - and clear
 * of the status bar and the cutout above it. Landscape full screen keeps the bottom-right of the safe area.
 *
 * The pane heights here are the ones a 16:9 pane takes at the two common phone widths, which is what
 * `PlayerPane(full = false)` draws: `Modifier.fillMaxWidth().aspectRatio(16f / 9f)`.
 */
class SkipPlacementTest {

    private val window = SkipPlacement.Rect(0f, 0f, 412f, 892f)
    private val insets = SkipPlacement.Insets(top = 32, bottom = 24, end = 0)
    private fun paneAt(width: Float, height: Float) = SkipPlacement.Rect(0f, 0f, width, height)

    @Test fun thePortraitPaneIsTheOwnerCaseAndThePillIsInsideIt() {
        // 412 x 892 dp: a 16:9 pane at the full width is 412 x 231.75
        val pane = paneAt(412f, 231.75f)
        val r = SkipPlacement.rect(portrait = true, pane = pane, window = window, insets = insets)
        assertTrue("inside the pane on every side", r.left >= pane.left && r.top >= pane.top && r.right <= pane.right && r.bottom <= pane.bottom)
        assertEquals("at its bottom-right corner", pane.right - SkipPlacement.PANE_PAD_DP, r.right, 0.01f)
        assertEquals("its bottom too", pane.bottom - SkipPlacement.PANE_PAD_DP, r.bottom, 0.01f)
        assertEquals("48 dp tall", 48f, r.height, 0.01f)
    }

    @Test fun itStaysInsideThePaneAtEveryPaneHeightAndWidth() {
        for (w in listOf(360f, 412f)) {
            for (h in listOf(180f, 220f, 260f)) {
                val pane = paneAt(w, h)
                val r = SkipPlacement.rect(portrait = true, pane = pane, window = window, insets = insets)
                assertTrue("inside at ${w}x$h: $r", r.left >= pane.left && r.top >= pane.top && r.right <= pane.right && r.bottom <= pane.bottom)
                assertEquals("48 dp tall at ${w}x$h", 48f, r.height, 0.01f)
            }
        }
    }

    @Test fun itNeverEntersTheTopStripOrTheCutout() {
        // a pane that begins at the very top of the window is the worst case: the pill must stay below the
        // status bar and the cutout, however short the pane
        for (h in listOf(180f, 220f, 260f)) {
            val pane = paneAt(360f, h)
            val r = SkipPlacement.rect(portrait = true, pane = pane, window = window, insets = insets)
            assertTrue("below the status bar at $h: ${r.top}", r.top >= SkipPlacement.Insets.TOP_GUARD_DP)
            assertTrue("below the cutout at $h: ${r.top}", r.top >= insets.top)
        }
    }

    @Test fun landscapeIsTheSafeAreaBottomRight() {
        val screen = SkipPlacement.Rect(0f, 0f, 892f, 412f)
        val nav = SkipPlacement.Insets(top = 0, bottom = 24, end = 0)
        val r = SkipPlacement.rect(portrait = false, pane = screen, window = screen, insets = nav)
        assertTrue("inside the safe area", r.left >= 0f && r.top >= 0f && r.right <= screen.right && r.bottom <= screen.bottom - nav.bottom)
        assertEquals("above the navigation bar", screen.bottom - nav.bottom - SkipPlacement.EDGE_PAD_DP, r.bottom, 0.01f)
        assertEquals("at the end edge", screen.right - SkipPlacement.EDGE_PAD_DP, r.right, 0.01f)
        assertEquals("48 dp tall", 48f, r.height, 0.01f)
    }

    @Test fun aCutoutOnTheEndEdgeIsClearedToo() {
        val screen = SkipPlacement.Rect(0f, 0f, 892f, 412f)
        val cut = SkipPlacement.Insets(top = 0, bottom = 24, end = 40)
        val r = SkipPlacement.rect(portrait = false, pane = screen, window = screen, insets = cut)
        assertTrue("the cutout's strip is not the pill's", r.right <= screen.right - cut.end)
    }

    @Test fun thePillIsAFingerTall() {
        assertEquals("SkipPill and the placement agree on the height", SkipPill.HEIGHT_DP, SkipPlacement.HEIGHT_DP)
    }
}
