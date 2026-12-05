package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

class PhoneNavTest {

    @Test fun aFullscreenPlayerCollapsesFirst() {
        assertEquals(PhoneNav.Back.COLLAPSE, PhoneNav.back(playing = true, expanded = true, landscape = false))
    }

    @Test fun aCollapsedPlayerLeavesTheChannelBeforeTheApp() {
        assertEquals(PhoneNav.Back.STOP, PhoneNav.back(playing = true, expanded = false, landscape = false))
    }

    @Test fun withNothingPlayingTheSystemClosesTheApp() {
        assertEquals(PhoneNav.Back.NONE, PhoneNav.back(playing = false, expanded = false, landscape = false))
    }

    // A landscape window is the whole screen already: there is no collapsed pane to go back to, so
    // neither a stale `expanded` flag nor the landscape itself may offer a collapse.
    @Test fun aLandscapePlayerLeavesTheChannelFirst() {
        assertEquals(PhoneNav.Back.STOP, PhoneNav.back(playing = true, expanded = true, landscape = true))
        assertEquals(PhoneNav.Back.STOP, PhoneNav.back(playing = true, expanded = false, landscape = true))
    }

    @Test fun aLandscapeWindowWithNothingPlayingClosesTheApp() {
        assertEquals(PhoneNav.Back.NONE, PhoneNav.back(playing = false, expanded = false, landscape = true))
    }
}
