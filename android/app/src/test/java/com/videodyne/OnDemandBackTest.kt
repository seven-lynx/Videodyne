package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Back out of On Demand, the owner's ruling (coordinator step 292): a title returns to the list it was
 * opened from and that list returns to the guide, so the way out is two presses and never more. The
 * library's pages are values (`OdNav.back`), so the stack is held here with no device and no player.
 *
 * The last test is the one that makes the rule structural: no page may answer Back with itself. A page
 * that does is the press that "does nothing", which is what the owner met.
 */
class OnDemandBackTest {

    @Test
    fun aTitleOpenedFromTheRailsIsTwoPressesFromTheGuide() {
        assertEquals("a film goes back to the rails", LibView.RAILS, OdNav.back(LibView.DETAIL, LibView.RAILS))
        assertNull("the rails go out to the guide", OdNav.back(LibView.RAILS, LibView.RAILS))
    }

    @Test
    fun aTitleOpenedFromTheGridIsTwoPressesFromTheGuide() {
        assertEquals("a film goes back to the grid", LibView.GRID, OdNav.back(LibView.DETAIL, LibView.GRID))
        assertNull("the grid goes out to the guide", OdNav.back(LibView.GRID, LibView.GRID))
    }

    @Test
    fun aSeriesGoesBackToItsOpenerAndThatListGoesOut() {
        assertEquals(LibView.GRID, OdNav.back(LibView.SERIES, LibView.GRID))
        assertNull(OdNav.back(LibView.GRID, LibView.GRID))
        assertEquals(LibView.RAILS, OdNav.back(LibView.SERIES, LibView.RAILS))
        assertNull(OdNav.back(LibView.RAILS, LibView.RAILS))
    }

    @Test
    fun backNeverAnswersWithThePageItIsOn() {
        for (view in LibView.values()) {
            for (from in LibView.values()) {
                assertTrue("$view from $from answered Back with itself", OdNav.back(view, from) != view)
            }
        }
    }

    @Test
    fun theTitlePageOffersAWayBackToTheGuide() {
        val detail = ItemDetail(id = 7, title = "Heat")
        val actions = InfoActions.libraryActions(detail, Verdict(id = 7, mode = "direct"), null)
        assertTrue("the title page has no play chip", actions.contains(InfoAction.PLAY))
        assertEquals("Back to guide is the last chip", InfoAction.GUIDE, actions.last())
        assertEquals("Back to guide", InfoActions.label(InfoAction.GUIDE, null, null))
        // a title the server cannot serve still has the way out
        assertEquals(listOf(InfoAction.GUIDE), InfoActions.libraryActions(ItemDetail(id = 7), null, null))
    }
}
