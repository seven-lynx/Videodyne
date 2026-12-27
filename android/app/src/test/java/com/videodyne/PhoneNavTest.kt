package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

class PhoneNavTest {

    // A station chip draws station rows, and every other chip draws the channel list: the phone never puts
    // a pinned music band under the channels, and never puts channel rows above the stations.
    @Test fun aStationChipDrawsStationRowsAndEveryOtherChipDrawsChannels() {
        assertEquals(PhoneNav.Rows.STATIONS, PhoneNav.rows(true))
        assertEquals(PhoneNav.Rows.CHANNELS, PhoneNav.rows(false))
    }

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

    // A fullscreen player answers a vertical swipe: up is the next channel, down the previous one, and
    // a drag shorter than the threshold changes nothing (`108-swch`).
    @Test fun anUpwardSwipeStepsToTheNextChannel() {
        assertEquals(PhoneNav.Flip.NEXT, PhoneNav.flip(-80f, 48f))
    }

    @Test fun aDownwardSwipeStepsToThePreviousChannel() {
        assertEquals(PhoneNav.Flip.PREV, PhoneNav.flip(80f, 48f))
    }

    @Test fun aSwipeUnderTheThresholdChangesNothing() {
        assertEquals(PhoneNav.Flip.NONE, PhoneNav.flip(-20f, 48f))
        assertEquals(PhoneNav.Flip.NONE, PhoneNav.flip(20f, 48f))
    }

    // The step is the TV's own wrap, so both clients reach the same channel from the same index.
    @Test fun aStepUpFromTheLastChannelWrapsToTheFirst() {
        assertEquals(0, PhoneNav.step(4, 5, 1))
    }

    @Test fun aStepDownFromTheFirstChannelWrapsToTheLast() {
        assertEquals(4, PhoneNav.step(0, 5, -1))
    }

    @Test fun anEmptyListStepsNowhere() {
        assertEquals(0, PhoneNav.step(2, 0, 1))
        assertEquals(0, PhoneNav.step(2, 0, -1))
    }

    // A channel tuned before a chip change is no longer in the filtered list, so the index is -1:
    // up lands on the first channel and down on the last.
    @Test fun aChannelOutsideTheFilteredListLandsOnFirstOrLast() {
        assertEquals(0, PhoneNav.step(-1, 5, 1))
        assertEquals(4, PhoneNav.step(-1, 5, -1))
    }
}
