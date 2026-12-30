package com.videodyne

import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The live player's transport, from the remote a Fire TV viewer holds (owner-reported, 2026-12-30).
 *
 * An Alexa remote has no rewind or fast-forward key: the seek answered the media keys and the D-pad read
 * Left as "previous channel" and Right as "open the guide", so a viewer on a live channel could not move in
 * the buffer at all. The Roku's live player binds left/right to `playerSeek(-30)` / `playerSeek(30)`
 * (`keys_player.brs`) and the web player's `PLAYER` table reads `ArrowLeft` / `ArrowRight` as a seek, so the
 * television app reads them the same way - and the banner names the arrows rather than the keys the remote
 * does not have.
 *
 * A JVM case has no remote to press, so this reads the two sources the way `GuideCellTest` does, and proves
 * it read the player rather than an empty string.
 */
class LivePlayerKeysTest {

    @Test
    fun theArrowsSeekInsteadOfLeavingTheChannelOrOpeningTheGuide() {
        val player = playerKey()
        assertTrue("playerKey was not found in AppVm.kt", player.isNotBlank())

        // the shape before the change: Left was the previous channel, Right was the guide
        assertFalse("Left still changes channel instead of seeking", LEFT_LAST.containsMatchIn(player))
        assertTrue("Left does not seek 30 s back", LEFT_SEEK.containsMatchIn(player))
        assertTrue("Right does not seek 30 s forward", RIGHT_SEEK.containsMatchIn(player))
        assertFalse("Right still opens the guide instead of seeking", RIGHT_GUIDE.containsMatchIn(player))

        // and what the arrows gave up stays one press away: OK and GUIDE still open the guide, and the
        // previous channel still has its own key
        assertTrue("OK no longer opens the guide", player.contains("KEYCODE_DPAD_CENTER") && player.contains("openGuide()"))
        assertTrue("KEYCODE_GUIDE no longer opens the guide", player.contains("KEYCODE_GUIDE"))
        assertTrue("the previous channel lost its key", player.contains("KEYCODE_LAST_CHANNEL -> goLastChannel()"))
    }

    @Test
    fun theBannerNamesTheKeysTheRemoteHas() {
        val screens = File(module(), "src/tv/java/com/videodyne/ui/Screens.kt").readText()
        assertFalse("the banner still names a play key the Alexa remote lacks", screens.contains("Press play to resume"))
        assertFalse("the banner still names a fast-forward key the Alexa remote lacks", FAST_FORWARD_KEY.containsMatchIn(screens))
        assertTrue("the live banner does not name the arrows that seek", ARROW_HINT.containsMatchIn(screens))
        // prove it read the banner's file rather than no file at all
        assertTrue("Screens.kt was not read", screens.contains("fun Osd("))
    }

    @Test
    fun `the patterns read the binding, not a name that happens to contain it`() {
        assertTrue(LEFT_SEEK.containsMatchIn("KeyEvent.KEYCODE_DPAD_LEFT -> seekBy(-30)"))
        assertTrue(RIGHT_SEEK.containsMatchIn("KeyEvent.KEYCODE_DPAD_RIGHT -> seekBy(30)"))
        assertFalse(LEFT_SEEK.containsMatchIn("KeyEvent.KEYCODE_DPAD_LEFT -> libCursor = OdNav.step(libCursor, n, -1)"))
        assertFalse(RIGHT_GUIDE.containsMatchIn("KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> openGuide()"))
    }

    /** `playerKey`'s body: from its signature to the blank line that ends it. */
    private fun playerKey(): String {
        val app = File(module(), "src/main/java/com/videodyne/AppVm.kt")
        if (!app.isFile) return ""
        val src = app.readText()
        val at = src.indexOf("private fun playerKey(")
        if (at < 0) return ""
        val end = src.indexOf("\n    }\n", at)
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
        val LEFT_SEEK = Regex("KEYCODE_DPAD_LEFT\\s*->\\s*seekBy\\(-30\\)")
        val RIGHT_SEEK = Regex("KEYCODE_DPAD_RIGHT\\s*->\\s*seekBy\\(30\\)")
        val LEFT_LAST = Regex("KEYCODE_DPAD_LEFT\\s*,\\s*KEYCODE_LAST_CHANNEL")
        val RIGHT_GUIDE = Regex("KEYCODE_DPAD_RIGHT\\s*,\\s*KEYCODE_DPAD_CENTER")
        val FAST_FORWARD_KEY = Regex("(?i)fast-forward to return to live")
        val ARROW_HINT = Regex("← →\\s+rewind and fast-forward")
    }
}
