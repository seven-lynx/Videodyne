package com.videodyne

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The gate for step 294: every television page is drawn inside `TvInset`'s 5% edge.
 *
 * The guide, the station page and the whole library are one `Column` in `WbtvRoot`, so the inset is one
 * seam there rather than a padding each screen can forget; the player's preview hole moves in with it.
 * This reads the source the way `SubtitleWordingTest` does - a JVM unit test has no compositor to measure -
 * and proves it read the screens, because a moved tree that finds nothing must not pass.
 */
class TvSafeAreaTest {

    @Test
    fun everyTelevisionPageIsDrawnInsideTheInset() {
        val module = module()
        val screens = File(module, "src/tv/java/com/videodyne/ui/Screens.kt").readText()
        val library = File(module, "src/tv/java/com/videodyne/ui/Library.kt").readText()

        // the two modes share one column, so this is the whole screen tree
        assertTrue("Screens.kt has no TvInset edge", screens.contains("TvInset.edge("))
        assertTrue("the guide column is not inset", INSET_COLUMN.containsMatchIn(screens))
        assertTrue("the preview hole did not move in with the guide", PREVIEW_INSET.containsMatchIn(screens))

        // prove it read the screens rather than an empty string
        for (name in listOf("WbtvRoot", "Guide", "MusicPage", "Header", "Toolbar")) {
            assertTrue("$name was not found in Screens.kt", Regex("fun $name\\(").containsMatchIn(screens))
        }
        for (name in listOf("Library", "LibraryHeader", "LibRails", "LibGrid", "LibDetail", "LibSeries")) {
            assertTrue("$name was not found in Library.kt", Regex("fun $name\\(").containsMatchIn(library))
        }
    }

    @Test
    fun theRuleFailsOnAPageThatStartsAtTheEdge() {
        val cropped = "if (vm.guideVisible) {\n Column(Modifier.fillMaxSize().background(t.bg)) {"
        assertFalse(seam(cropped))
        val inset = "val inset = TvInset.edge(screenW.value).dp\nColumn(Modifier.fillMaxSize().padding(horizontal = inset)) {\n" +
            "val pvPad = Modifier.padding(start = 12.dp * u + inset)"
        assertTrue(seam(inset))
    }

    private fun seam(src: String) = src.contains("TvInset.edge(") && INSET_COLUMN.containsMatchIn(src)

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

    private companion object {
        val INSET_COLUMN = Regex("padding\\(horizontal = inset\\)")
        val PREVIEW_INSET = Regex("start = 12\\.dp \\* u \\+ inset")
    }
}
