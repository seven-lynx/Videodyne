package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

class PhoneNavTest {

    @Test fun aFullscreenPlayerCollapsesFirst() {
        assertEquals(PhoneNav.Back.COLLAPSE, PhoneNav.back(playing = true, expanded = true))
    }

    @Test fun aCollapsedPlayerLeavesTheChannelBeforeTheApp() {
        assertEquals(PhoneNav.Back.STOP, PhoneNav.back(playing = true, expanded = false))
    }

    @Test fun withNothingPlayingTheSystemClosesTheApp() {
        assertEquals(PhoneNav.Back.NONE, PhoneNav.back(playing = false, expanded = false))
    }
}
