package com.videodyne

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone pane's transport, and when it may leave the screen (owner-relayed, 2026-12-30).
 *
 * `PlayerPane` says the transport fades while something plays and stays while paused or tuning, but the
 * guard read `if (controls && !vm.paused)`: a channel still tuning, or a film still loading, lost the
 * transport four seconds in, which is the state a viewer is looking at it in - the Fire TV's cold resolve
 * measured 32 s on the same build. A JVM case has no compositor, so this reads the pane the way
 * `GuideCellTest` reads the guide.
 */
class PhoneTransportTest {

    @Test
    fun theFadeWaitsForThePictureToPlay() {
        val pane = playerPane()
        assertTrue("PlayerPane was not found in PhoneScreens.kt", pane.isNotBlank())
        // the guard names both holds the pane's own comment promises
        assertTrue("the transport can fade while the picture is still tuning", FADE_GUARD.containsMatchIn(pane))
        assertFalse("the guard still names only the pause", OLD_GUARD.containsMatchIn(pane))
        // and the four seconds are still what ends it, so the transport is not pinned up forever
        assertTrue("nothing ends the fade", pane.contains("delay(4000)"))
        assertTrue("a paused picture no longer keeps the transport", pane.contains("!vm.paused"))
    }

    @Test
    fun `the pane still draws the transport and its two bars`() {
        val pane = playerPane()
        // the film's own length and the channel's programme track: the bar the report was about
        assertTrue("the film's progress track is gone", FILM_BAR.containsMatchIn(pane))
        assertTrue("the channel's programme track is gone", LIVE_BAR.containsMatchIn(pane))
        assertTrue("the transport is no longer gated on controls", pane.contains("if (controls) {"))
    }

    /** `PlayerPane`'s body: from its signature to the line that closes the composable. */
    private fun playerPane(): String {
        val file = File(module(), "src/phone/java/com/videodyne/ui/PhoneScreens.kt")
        if (!file.isFile) return ""
        val src = file.readText()
        val at = src.indexOf("private fun PlayerPane(")
        if (at < 0) return ""
        val end = src.indexOf("\nprivate fun behindBy(", at)
        return if (end < 0) src.substring(at) else src.substring(at, end)
    }

    /** The module, from wherever the test runner starts (the helper `GuideCellTest` uses). */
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
        val FADE_GUARD = Regex("if \\(controls && !vm\\.paused && !vm\\.buffering\\)")
        val OLD_GUARD = Regex("if \\(controls && !vm\\.paused\\) \\{ delay")

        // the film's track: a 3 dp box filled by the file's own fraction
        val FILM_BAR = Regex("height\\(3\\.dp\\)[^\\n]*\\n\\s*Box\\(Modifier\\.fillMaxWidth\\(frac\\)")
        // the channel's: the same box, filled by the programme's fraction
        val LIVE_BAR = Regex("val start = on\\?\\.start \\?: cur\\.start")
    }
}
