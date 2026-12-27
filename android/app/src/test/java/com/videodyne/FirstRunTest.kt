package com.videodyne

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The address prompt, as a rule with no Activity and no `SharedPreferences`: a first start with no server
 * asks once, the flag it keeps makes the second start silent, and a saved address is never asked for.
 * Held here, so both launches are proven without a device.
 */
class FirstRunTest {

    @Test
    fun aFirstStartWithNoServerAsks() {
        assertTrue(FirstRun.asks("", false))
    }

    @Test
    fun aSecondStartWithTheFlagKeptDoesNotAsk() {
        // `Prefs.firstRunSeen` is written by the first start, before the screen opens, so backing out of the
        // prompt still counts: the next launch lands on the guide.
        assertFalse(FirstRun.asks("", true))
    }

    @Test
    fun aConfiguredServerIsNeverAskedFor() {
        assertFalse(FirstRun.asks("http://192.168.1.110:8420", false))
        assertFalse(FirstRun.asks("http://192.168.1.110:8420", true))
    }

    @Test
    fun anAddressOfSpacesIsTreatedAsNoServer() {
        assertTrue(FirstRun.asks("   ", false))
    }
}
