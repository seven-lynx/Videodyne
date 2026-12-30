package com.videodyne

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The TV safe area (coordinator step 294). A television that overscans cuts the outermost few percent of
 * the frame, and the guide's channel plate began at x=0, so the numbers and the yellow highlight bar of a
 * cropped set were cut. Android's television layout guidance is a 5% margin per side; at the 960x540
 * design frame that is 48 dp, and at 1280x720 it is 64 dp.
 *
 * Pure arithmetic, so the number is held here rather than by a device nobody has in the room.
 */
class TvInsetTest {

    @Test
    fun fivePercentOfEachSideOfTheDesignFrame() {
        assertEquals(48f, TvInset.edge(960f), 0.001f)
        assertEquals(64f, TvInset.edge(1280f), 0.001f)
        assertEquals(864f, TvInset.content(960f), 0.001f)
        assertEquals(1152f, TvInset.content(1280f), 0.001f)
    }

    @Test
    fun aFrameTooSmallToInsetKeepsItsWholeWidth() {
        assertEquals(0f, TvInset.edge(0f), 0f)
        assertEquals(0f, TvInset.content(0f), 0f)
    }

    @Test
    fun theBottomKeepsTheSameFivePercentTheSidesDo() {
        // 540 dp is a 1080p set at 2.0 density: 27 dp is 54 px, the margin the 2026-12-29 proof asked for
        assertEquals(27f, TvInset.height(540f), 0.001f)
        assertEquals(18f, TvInset.height(360f), 0.001f)
        assertEquals(0f, TvInset.height(0f), 0f)
    }

    @Test
    fun thePageKeepsTheSameMarginAtTheTopAsAtTheBottom() {
        // The 2026-12-30 pixel scan of the guide: 96 px each side, 76 px bottom, 0 px top at 1080p. The root
        // padded the sides and the bottom through `TvInset` and left the top on the frame's own edge.
        val page = page()
        assertTrue("WbtvRoot was not found in Screens.kt", page.isNotBlank())
        assertTrue("the page keeps no top margin", TOP_PAD.containsMatchIn(page))
        assertTrue("the bottom margin it already had is gone", page.contains("bottom = insetY"))
        assertTrue("the sides keep their margin", page.contains("padding(horizontal = inset)"))

        // and the number is the one every planned canvas gets: the top is the frame's own 5%
        for (canvas in 360..1080 step 90) {
            val h = canvas.toFloat()
            assertEquals(
                "canvas $canvas: the top margin is not the frame's 5%",
                h * TvInset.FRACTION,
                TvInset.height(h),
                0.001f,
            )
        }
    }

    /** `WbtvRoot`'s body: from its signature to the branch that draws the library's own pages. */
    private fun page(): String {
        var at: File? = File("").absoluteFile
        repeat(4) {
            val here = at
            if (here != null) {
                val root = File(here, "app")
                val module = if (File(here, "src/main/java/com/videodyne").isDirectory) here else root
                val screens = File(module, "src/tv/java/com/videodyne/ui/Screens.kt")
                if (screens.isFile) {
                    val src = screens.readText()
                    val from = src.indexOf("fun WbtvRoot(")
                    if (from < 0) return ""
                    val end = src.indexOf("val pvAlign", from)
                    return if (end < 0) src.substring(from) else src.substring(from, end)
                }
            }
            at = here?.parentFile
        }
        return ""
    }

    private companion object {
        val TOP_PAD = Regex("padding\\(top = insetY, bottom = insetY\\)")
    }
}
