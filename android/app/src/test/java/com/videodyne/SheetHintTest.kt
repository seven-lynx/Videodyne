package com.videodyne

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The card's last line (coordinator step 293). It promised "OK go" whatever the card offered, and a
 * card with no action (a music track has no servable file) consumed the press and did nothing - the
 * owner's "OK goes..." over a picture that never changed. A hint may only name a key the card answers.
 */
class SheetHintTest {

    @Test
    fun aCardWithActionsNamesOk() {
        val footer = SheetHint.footer(hasActions = true)
        assertTrue(footer.contains("OK"))
        assertTrue(footer.contains("close"))
    }

    @Test
    fun aCardWithNoActionDoesNotPromiseOk() {
        val footer = SheetHint.footer(hasActions = false)
        assertFalse("an actionless card still promises OK: $footer", footer.contains("OK"))
        assertTrue(footer.contains("close"))
    }
}
