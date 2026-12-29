package com.videodyne

import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The loading splash is the approved 2026-12-28 art, and the manifest that regenerates it points at it
 * (coordinator step 291). Before this the drawable was the 2026-11-25 teal 3D set and `brand.json` still
 * named that master and the old orange and gold, so `node brand/export.mjs` would put the teal art back.
 *
 * The bytes are the proof: the drop-in was approved at a named sha256 in the design note
 * (`reports/2026-12-28-videodyne-splash-design.md`), so a test compares bytes rather than eyeballing a
 * resample. The Roku's two splash frames are checked the same way, because they were the same teal art.
 */
class SplashArtTest {

    private val drawable = "ad79a0307e9cd3d786bbe18934630c833726709c95e72d176c3ff225f5a5886c"
    private val master = "4cbb95a1e4b692165e189120597e6e9bdf97898056fd67641c042495c375c91f"
    private val rokuFhd = "afa19ac48f06d7a33f58ec5d5de998a445299c29c5a6a5edfb4dfa593e35b26b"
    private val rokuHd = "e12d54f3176f298d7148f58a13e09d64e23a18225872c468041cae35e21263f8"

    @Test
    fun theAndroidDrawableIsTheApprovedSplash() {
        val f = File(module(), "src/main/res/drawable-nodpi/splash.png")
        assertEquals("the drawable is not the approved file", drawable, sha(f))
        assertEquals(35699, f.length())
        assertEquals("1060x420", pngSize(f))
    }

    @Test
    fun theWebCopyIsTheSameApprovedFile() {
        val module = module()
        val root = root()
        assertArrayEquals(
            "public/img/splash.png is not the approved drawable",
            File(module, "src/main/res/drawable-nodpi/splash.png").readBytes(),
            File(root, "public/img/splash.png").readBytes(),
        )
    }

    @Test
    fun theManifestNamesTheMasterAndTheColorsTheMarkUses() {
        val module = module()
        val root = root()
        val masterFile = File(root, "Images/Assets/5.png")
        assertEquals("the splash master is not the approved 2x source", master, sha(masterFile))
        assertEquals("2120x840", pngSize(masterFile))

        val brand = File(root, "brand/brand.json").readText()
        assertTrue("the manifest still names another splash master", brand.contains("\"master\": \"Images/Assets/5.png\""))
        assertTrue("a splash copy is not the approved width", brand.contains("\"width\": 1060"))
        assertTrue("the art palette still carries the old orange", brand.contains("\"orange\": \"#FB7F0D\""))
        assertTrue("the art palette still carries the old gold", brand.contains("\"gold\": \"#FEC506\""))
    }

    @Test
    fun theRokuSplashFramesAreTheApprovedScreens() {
        val module = module()
        val root = root()
        val fhd = File(root, "roku/images/splash_fhd.png")
        val hd = File(root, "roku/images/splash_hd.png")
        assertEquals("the Roku FHD splash is still the teal art", rokuFhd, sha(fhd))
        assertEquals("the Roku HD splash is still the teal art", rokuHd, sha(hd))
        assertEquals("1920x1080", pngSize(fhd))
        assertEquals("1280x720", pngSize(hd))
    }

    private fun sha(file: File): String =
        MessageDigest.getInstance("SHA-256").digest(file.readBytes()).joinToString("") { "%02x".format(it) }

    /** Width x height from the PNG's IHDR. */
    private fun pngSize(file: File): String {
        val b = file.readBytes()
        fun int(at: Int) = ((b[at].toInt() and 0xff) shl 24) or ((b[at + 1].toInt() and 0xff) shl 16) or
            ((b[at + 2].toInt() and 0xff) shl 8) or (b[at + 3].toInt() and 0xff)
        return "${int(16)}x${int(20)}"
    }

    /** The repository root: the module is its `android/` child. */
    private fun root(): File = checkNotNull(module().parentFile?.parentFile) { "the repository root is not above the android module" }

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
