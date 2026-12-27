package com.videodyne

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The owner's ruling, as a gate: subtitles and audio are a list a viewer opens, never a cycle a press steps
 * through. A string either app can show is a Kotlin literal or a value in the resources, so this reads both
 * trees and fails on the word in either. An identifier (`cycleSpeed`) and a comment are not shown to anyone,
 * which is the line the scan draws: literals and resource text only.
 *
 * It also proves it read something - a moved source tree would otherwise pass by finding no strings at all -
 * and that the pattern catches the word rather than a name that happens to contain it.
 */
class SubtitleWordingTest {
    private val cycle = Regex("(?i)\\bcycl(e|es|ing)\\b")

    @Test
    fun `no string either app can show calls a track control a cycle`() {
        val module = module()
        val roots = listOf("src/main", "src/tv", "src/phone").map { File(module, it) }.filter { it.isDirectory }
        assertTrue("no source tree was found under ${module.path}", roots.size >= 2)

        val hits = mutableListOf<String>()
        var literals = 0
        var resourceText = 0
        for (root in roots) {
            root.walkTopDown().filter { it.isFile }.forEach { f ->
                when (f.extension) {
                    "kt" -> for (m in Regex("\"([^\"\\\\\\n]*)\"").findAll(f.readText())) {
                        literals++
                        val shown = m.groupValues[1]
                        if (cycle.containsMatchIn(shown)) hits += "${f.path}: $shown"
                    }
                    "xml" -> for (m in Regex(">([^<>]+)<").findAll(f.readText())) {
                        if (m.groupValues[1].isBlank()) continue
                        resourceText++
                        if (cycle.containsMatchIn(m.groupValues[1])) hits += "${f.path}: ${m.groupValues[1].trim()}"
                    }
                }
            }
        }

        // a scan that read nothing passes everything, so it must have read the screens
        assertTrue("no Kotlin string literal was read", literals > 100)
        assertTrue("no resource text was read", resourceText > 0)
        assertTrue(hits.joinToString("\n"), hits.isEmpty())
    }

    @Test
    fun `the gate reads the word, not a name that happens to contain it`() {
        assertTrue(cycle.containsMatchIn("Cycle subtitles"))
        assertTrue(cycle.containsMatchIn("subtitles: cycle"))
        assertTrue(cycle.containsMatchIn("cycling the tracks"))
        assertTrue(!cycle.containsMatchIn("cycleSpeed"))
        assertTrue(!cycle.containsMatchIn("recycle"))
    }

    /** The module, from wherever the test runner starts: the directory that owns `src/main/java/com/videodyne`. */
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
