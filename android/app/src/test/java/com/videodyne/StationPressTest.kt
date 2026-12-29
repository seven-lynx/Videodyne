package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * What OK means on the Music Videos and Radio station page (coordinator step 293).
 *
 * The cursor on that page sits on a station row, not on the schedule grid, so the key that tunes a
 * channel in the grid has to tune the station here: a short press watches the station under the cursor,
 * a held press opens the card for the track (the guide grid's own short/hold split). Before this, every
 * press opened the card, and a music track has no servable file, so the card could only refuse and OK
 * did nothing. Pure, so the rule is held here.
 */
class StationPressTest {

    @Test
    fun aShortOkTunesTheStationUnderTheCursor() {
        assertEquals(StationPress.Action.TUNE, StationPress.ok(held = false, stations = 49))
    }

    @Test
    fun aHeldOkOpensTheTrackCard() {
        assertEquals(StationPress.Action.CARD, StationPress.ok(held = true, stations = 49))
    }

    @Test
    fun aPageWithNoStationsHasNoPress() {
        assertEquals(StationPress.Action.NONE, StationPress.ok(held = false, stations = 0))
        assertEquals(StationPress.Action.NONE, StationPress.ok(held = true, stations = 0))
    }
}
