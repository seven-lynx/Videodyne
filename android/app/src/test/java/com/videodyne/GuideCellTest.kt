package com.videodyne

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The guide cell's two lines, and the bottom of the grid (the 2026-12-29 Fire TV proof).
 *
 * The proof found two things on one screen: `Plebs / S2E2 - The Be...` had its episode line sliced by the
 * cell's bottom edge, and row 116 ran into the frame's last pixel row. The cell's texts carried no line
 * height, so material's type scale gave a 12.5 sp run a 24 sp line - two of those are 48 dp in a row the plan
 * draws at about 45 dp - and the page column had a horizontal inset only.
 *
 * A JVM unit test has no compositor to measure, so this reads the source the way `TvSafeAreaTest` does, and
 * proves it read the composables rather than an empty string.
 */
class GuideCellTest {

    @Test
    fun bothOfACellsLinesCarryTheHeightTheRowCanHold() {
        val screens = File(module(), "src/tv/java/com/videodyne/ui/Screens.kt").readText()
        assertTrue("the cell's title has no line height", TITLE_LINE.containsMatchIn(screens))
        assertTrue("the cell's episode line has no line height", SUB_LINE.containsMatchIn(screens))
        // and they are the numbers the plan's arithmetic holds, not two literals that can drift from it
        assertTrue("the title's line height is not GuideLayout.CELL_TITLE_LINE", screens.contains("lineHeight = (GuideLayout.CELL_TITLE_LINE * u).sp"))
        assertTrue("the episode line's height is not GuideLayout.CELL_SUB_LINE", screens.contains("lineHeight = (GuideLayout.CELL_SUB_LINE * u).sp"))

        // prove it read the cell rather than the channel name, which carried these heights all along
        assertTrue("Cell was not found in Screens.kt", Regex("fun Cell\\(").containsMatchIn(screens))
    }

    @Test
    fun theBandsBoxesAskTheSameArithmeticAsTheGrids() {
        // The 2026-12-30 proof: on the music page the selected track (`Jud...` / `6:48`) and the live boxes
        // (`Billie Eilish` / `7:00 AM`) sliced their time line, while the plain boxes beside them were whole.
        // `Cell` was given 14/13 dp heights by 35abe39; the band's box is a second drawing of the same two
        // lines, at GuideLayout.ROW rather than plan's rowH, and it was given neither height.
        val screens = File(module(), "src/tv/java/com/videodyne/ui/Screens.kt").readText()
        val band = bandBox(screens)
        assertTrue("BandBox was not found in Screens.kt", band.isNotBlank())
        assertTrue("the band's title carries no line height", TITLE_LINE.containsMatchIn(band))
        assertTrue("the band's time line carries no line height", SUB_LINE.containsMatchIn(band))
        // and the row it draws at holds them at every scale: the same question the grid asks of plan
        for (u in listOf(1f, 1.25f, 2f, 3f)) {
            assertTrue(
                "the two lines do not fit the band's ${GuideLayout.ROW} dp row at $u",
                GuideLayout.cellFits(GuideLayout.ROW * u, u),
            )
        }
    }

    @Test
    fun theTwoLinesFitEveryRowThePlanDraws() {
        // the row the proof measured, and every other one: the grid must never slice the episode line
        for (canvas in 300..900 step 10) {
            val u = canvas / 540f
            val area = canvas - (172f + 30f) * u // Header and Toolbar, as GuideLayoutTest measures them
            val p = GuideLayout.plan(area, channels = 7, u = u)
            if (!p.visible) continue
            assertTrue(
                "canvas $canvas: the two lines do not fit a ${p.rowH} dp row",
                GuideLayout.cellFits(p.rowH, u),
            )
        }
    }

    @Test
    fun theRuleFailsOnTheCellThatHadNoLineHeight() {
        // the shape the proof photographed: two bare fontsizes, the material type scale's 24 sp lines behind them
        val before = """Text(p.title, color = txt, fontWeight = FontWeight.Bold, fontSize = (12.5f * u).sp,
                maxLines = 2, overflow = TextOverflow.Ellipsis)"""
        assertFalse(TITLE_LINE.containsMatchIn(before))
        assertTrue(GuideLayout.cellFits(45f, 1f))
        assertFalse("a 24 sp line twice over must not fit the row the proof measured", 2f * 24f + 2f <= 45f - 4f)
    }

    @Test
    fun theGridEndsInsideTheBottomSafeArea() {
        val screens = File(module(), "src/tv/java/com/videodyne/ui/Screens.kt").readText()
        assertTrue("the page column keeps no bottom margin", BOTTOM_INSET.containsMatchIn(screens))
        assertTrue("Screens.kt has no TvInset height", screens.contains("TvInset.height("))
        // the sides were right and stay untouched: the same horizontal inset the 294 gate holds
        assertTrue("the side margin moved", screens.contains("padding(horizontal = inset)"))
    }

    /** The band's box body: from its signature to the blank line that ends it. */
    private fun bandBox(screens: String): String {
        val at = screens.indexOf("fun BandBox(")
        if (at < 0) return ""
        val end = screens.indexOf("\n}\n", at)
        return if (end < 0) screens.substring(at) else screens.substring(at, end)
    }

    /** The module, from wherever the test runner starts (the helper `TvSafeAreaTest` uses). */
    private fun module(): File {
        var at: File? = File("").absoluteFile
        repeat(4) {
            val here = at
            if (here != null) {
                if (File(here, "src/main/java/com/videodyne").isDirectory) return here
                val app = File(here, "app")
                if (File(app, "src/main/java/com/videodyne").isDirectory) return app
            }
            at = here?.parentFile
        }
        throw AssertionError("the android module was not found from ${File("").absolutePath}")
    }

    private companion object {
        val TITLE_LINE = Regex("lineHeight = \\(GuideLayout\\.CELL_TITLE_LINE \\* u\\)\\.sp")
        val SUB_LINE = Regex("lineHeight = \\(GuideLayout\\.CELL_SUB_LINE \\* u\\)\\.sp")
        val BOTTOM_INSET = Regex("padding\\(top = insetY, bottom = insetY\\)")
    }
}
