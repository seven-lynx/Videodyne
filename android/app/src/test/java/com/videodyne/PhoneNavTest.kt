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

    // The Library tab is a page the view model holds, so Back walks it a page at a time before it leaves the
    // tab: a series or a film steps back inside the library, the screen of rails steps out of it, and a picture
    // that is playing is still the louder thing (`58-anod/a5`).
    @Test fun aLibraryPageStepsBackBeforeTheTab() {
        assertEquals(PhoneNav.Back.PAGE, PhoneNav.back(playing = false, expanded = false, landscape = false, page = LibView.SERIES))
        assertEquals(PhoneNav.Back.PAGE, PhoneNav.back(playing = false, expanded = false, landscape = false, page = LibView.DETAIL))
        assertEquals(PhoneNav.Back.PAGE, PhoneNav.back(playing = false, expanded = false, landscape = false, page = LibView.GRID))
    }

    @Test fun theScreensRailsLeaveTheTab() {
        assertEquals(PhoneNav.Back.TAB, PhoneNav.back(playing = false, expanded = false, landscape = false, page = LibView.RAILS))
    }

    @Test fun aPlayingPictureIsHeardBeforeTheLibrary() {
        assertEquals(PhoneNav.Back.STOP, PhoneNav.back(playing = true, expanded = false, landscape = false, page = LibView.SERIES))
        assertEquals(PhoneNav.Back.STOP, PhoneNav.back(playing = true, expanded = false, landscape = true, page = LibView.RAILS))
        assertEquals(PhoneNav.Back.COLLAPSE, PhoneNav.back(playing = true, expanded = true, landscape = false, page = LibView.SERIES))
    }

    // The Downloads tab keeps no page of its own, so one press leaves it - and a picture that is playing is
    // still the louder thing, exactly as it is over the library (`58-anod/a6`).
    @Test fun theDownloadsTabLeavesOnOnePress() {
        assertEquals(PhoneNav.Back.TAB, PhoneNav.back(playing = false, expanded = false, landscape = false, downloads = true))
        assertEquals(PhoneNav.Back.STOP, PhoneNav.back(playing = true, expanded = false, landscape = false, downloads = true))
        assertEquals(PhoneNav.Back.COLLAPSE, PhoneNav.back(playing = true, expanded = true, landscape = false, downloads = true))
    }
}
