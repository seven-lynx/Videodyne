package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What a build holds against what a viewer typed: a preset answers only a name never written,
 * so a typed address wins and a cleared one stays cleared. Held here, so the rule is proven with no device
 * and no `SharedPreferences`.
 */
class DefaultsTest {

    @Test
    fun aStoredAddressWinsOverThePreset() {
        assertEquals("http://192.168.8.227:8420", Defaults.kept("http://192.168.8.227:8420", true, "https://home:8443"))
    }

    // Clearing the address writes "" rather than removing the name, so "set to empty" has to be a choice the
    // build respects: a forgotten server that came back on the next launch was never forgotten.
    @Test
    fun aClearedAddressStaysCleared() {
        assertEquals("", Defaults.kept("", true, "https://home:8443"))
    }

    @Test
    fun anAddressNeverWrittenFallsToThePreset() {
        assertEquals("https://home:8443", Defaults.kept("", false, "https://home:8443"))
    }

    @Test
    fun aPlainBuildOnANewInstallIsEmpty() {
        assertEquals("", Defaults.kept("", false, ""))
    }

    @Test
    fun theAssignmentRowsNameTheirKeysAndTheirChoices() {
        // Both screens draw the two Channel assignment settings from one description: the key each row writes,
        // the sentence over it, and the enum values with the words a viewer reads.
        val rows = Assignments.rows
        assertEquals(listOf("channelOverlap", "duplicateItems"), rows.map { it.key })
        assertEquals(Assignments.overlap, rows[0].options)
        assertEquals(Assignments.duplicates, rows[1].options)
        assertTrue(rows.all { it.label.isNotBlank() })
        assertEquals("The one whose tag is rarest", Assignments.label("single", rows[0].options))
        assertEquals("Keep both copies", Assignments.label("keep", rows[1].options))
        // each row writes its one key through PUT /api/settings, and both re-plan what the guide puts on air
        assertTrue(rows.all { Assignments.replans(it.key) })
    }

    @Test
    fun setupChannelAssignmentIsTwoEnumsAndBothReplanTheGuide() {
        // `docs/SETTINGS.md`: `channelOverlap` is `multi` | `single`, `duplicateItems` is `keep` | `oneCopy` |
        // `preferLocal`. A server that has never been written answers the default, not nothing.
        assertEquals(listOf("multi", "single"), Assignments.overlap.map { it.first })
        assertEquals(listOf("keep", "oneCopy", "preferLocal"), Assignments.duplicates.map { it.first })
        assertEquals("multi", Assignments.current(null, Assignments.overlap))
        assertEquals("oneCopy", Assignments.current("oneCopy", Assignments.duplicates))
        assertEquals("multi", Assignments.current("bogus", Assignments.overlap))
        assertEquals("Prefer the folder copy", Assignments.label("preferLocal", Assignments.duplicates))
        // both decide which channel a title lands on, so both re-read the plan the server has just replaced
        assertTrue(Assignments.replans("channelOverlap"))
        assertTrue(Assignments.replans("duplicateItems"))
        assertFalse(Assignments.replans("adsEnabled"))
    }
}
