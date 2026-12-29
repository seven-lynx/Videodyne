package com.videodyne

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The two label defects the owner saw on the Fire TV guide in beta 18 (coordinator step 286): a
 * programme cell cut its title at one line (`Linki...`, `Flo Rid...`), and a long header title ran under
 * the clock at the header's top end.
 *
 * Compose measures text at draw time, so the rule is held as a source gate, the way `TvSafeAreaTest`
 * holds the inset: the cell's title may take two lines and its subtitle is drawn only when the title
 * settled on one, and the header's text column stops short of the clock. Both are read from the one file
 * the TV draws and proved to have been found, so a moved tree cannot pass on an empty scan.
 */
class GuideTextTest {

    private fun source(): String = File(module(), "src/tv/java/com/videodyne/ui/Screens.kt").readText()

    @Test
    fun aProgramCellTitleCanTakeTwoLinesAndKeepsItsSubtitleWhenItIsOne() {
        val src = source()
        val cell = src.substringAfter("private fun Cell(", missingDelimiterValue = "")
            .substringBefore("@Composable")
        assertTrue("Cell() was not found in Screens.kt", cell.isNotEmpty())
        assertTrue("the cell title is still cut at one line", cell.contains("maxLines = 2"))
        assertTrue("the cell does not measure its title before drawing the subtitle", cell.contains("onTextLayout"))
        // the subtitle is the second line only when the title did not take it
        assertTrue("the subtitle is not decided by the title's measured lines", cell.contains("titleLines"))
    }

    @Test
    fun theHeaderTextStopsShortOfTheClock() {
        val src = source()
        val header = src.substringAfter("private fun Header(", missingDelimiterValue = "")
            .substringBefore("// ------------------------------------------------------------------ filter chips")
        assertTrue("Header() was not found in Screens.kt", header.isNotEmpty())
        assertTrue(
            "the header's text column still runs under the clock",
            header.contains("padding(end = if (t.previewRight) 0.dp else (96 * u).dp)"),
        )
    }

    /** The module, from wherever the test runner starts (the helper `SubtitleWordingTest` uses). */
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
}
