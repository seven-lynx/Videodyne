package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * What a build holds against what a viewer typed (`90-beta/b1`): a preset answers only a name never written,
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
}
