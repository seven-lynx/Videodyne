package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The library's cursor (`58-anod/b2`): the TV's answer to the web's `odMove`/`odBack`/`odPage`, with a rail
 * and a tile in it, the hero above the first rail, and a grid that steps a line rather than the shelf. Pure,
 * so a test walks the D-pad without a device.
 */
class OdNavTest {
    private fun row(id: Int, position: Double? = null, duration: Double? = null) =
        CatalogueRow(kind = "movie", id = id, title = "M$id", posterId = id, position = position, duration = duration)

    private val rails = listOf(
        Rail(id = "added", title = "Recently added", kind = "added", items = listOf(row(1), row(2), row(3))),
        Rail(id = "g:Horror", title = "Horror", kind = "genre", items = listOf(row(4))),
    )

    @Test
    fun leftAndRightWalkOneShelfAndStopAtItsEnds() {
        var c = LibCursor(0, 0)
        c = OdNav.step(c, 3, 1)
        assertEquals(LibCursor(0, 1), c)
        assertEquals(LibCursor(0, 2), OdNav.step(OdNav.step(c, 3, 1), 3, 1)) // three tiles, so 2 is the end
        assertEquals(LibCursor(0, 0), OdNav.step(LibCursor(0, 2), 3, -3))
    }

    @Test
    fun upFromTheFirstRailStandsOnTheHeroAndDownComesBack() {
        val first = LibCursor(0, 1)
        assertEquals(LibCursor(OdNav.HERO, 0), OdNav.rail(first, -1, rails, hero = true))
        assertEquals(LibCursor(OdNav.HERO, 1), OdNav.step(LibCursor(OdNav.HERO, 0), 0, 1)) // the hero's two buttons
        // the hero's buttons are not tiles, so coming back down lands on the rail's first one
        assertEquals(LibCursor(0, 0), OdNav.rail(LibCursor(OdNav.HERO, 0), 1, rails, hero = true))
        // with no hero there is nothing above the first rail, so Up is a dead key rather than a jump
        assertEquals(first, OdNav.rail(first, -1, rails, hero = false))
    }

    @Test
    fun aShorterRailCannotKeepTheTileIndexTheLastOneHad() {
        assertEquals(LibCursor(1, 0), OdNav.rail(LibCursor(0, 2), 1, rails, hero = false))
        // a page that comes back shorter clamps the cursor onto the last tile it has
        assertEquals(LibCursor(0, 2), OdNav.clamp(LibCursor(0, 5), rails, hero = false))
        assertEquals(LibCursor(0, 0), OdNav.clamp(LibCursor(0, 5), emptyList(), hero = false))
    }

    @Test
    fun theGridStepsAWholeLineRatherThanWrappingOntoIt() {
        assertEquals(LibCursor(0, 6), OdNav.gridStep(LibCursor(0, 1), 12, 0, 1))
        assertEquals(LibCursor(0, 1), OdNav.gridStep(LibCursor(0, 6), 12, 0, -1))
        assertEquals(LibCursor(0, 1), OdNav.gridStep(LibCursor(0, 0), 12, 1, 0))
        assertEquals(LibCursor(0, 11), OdNav.gridStep(LibCursor(0, 11), 12, 1, 0)) // the last tile is the end
        assertEquals(LibCursor(0, 0), OdNav.gridStep(LibCursor(0, 0), 0, 1, 0))
    }

    @Test
    fun theScreensWrapAndTheHeroIsBuiltFromWhatCarriesArt() {
        assertEquals("home", OdNav.screenStep("tv", 1))
        assertEquals("tv", OdNav.screenStep("home", -1))
        assertEquals("Recently added", OdNav.heroOf(rails)?.first?.title)
        // only what has art can be a billboard: a genre rail is not a hero, and neither is nothing
        assertNull(OdNav.heroOf(listOf(Rail(id = "g:X", title = "X", kind = "genre", items = listOf(row(9))))))
        assertNull(OdNav.heroOf(emptyList()))
    }

    @Test
    fun theHeroOffersAResumeOnlyWhenThereIsAPlaceToResume() {
        assertEquals("Play from beginning", OdNav.heroPlayLabel(row(1)))
        assertEquals("Resume at 14:02", OdNav.heroPlayLabel(row(1, position = 842.0, duration = 7260.0)))
    }

    @Test
    fun backWalksOnePageAndBothListsAreTheLastStepOut() {
        assertEquals(LibView.SERIES, OdNav.back(LibView.DETAIL, LibView.SERIES))
        assertEquals(LibView.GRID, OdNav.back(LibView.DETAIL, LibView.GRID))
        // either On Demand list is one press from the guide (step 292): the grid does not detour to the rails
        assertNull(OdNav.back(LibView.GRID, LibView.GRID))
        assertNull(OdNav.back(LibView.RAILS, LibView.RAILS)) // null is the guide
        // and a page never answers Back with itself
        assertNull(OdNav.back(LibView.SERIES, LibView.SERIES))
    }

    @Test
    fun theChipsAreTheOrdersAndTheFacetsOnlyWhenTheFiltersAreOpen() {
        val facets = Facets(genre = listOf(GenreCount("Horror", 3)), year = listOf(YearCount(1995, 2)), type = KindCount(2, 1))
        val closed = OdNav.chips(RailScope(), "title", facets, filters = false)
        assertEquals(5, closed.size) // four orders and the disclosure
        assertEquals("A–Z", closed[0].label)
        assertTrue(closed[0].on)
        val open = OdNav.chips(RailScope(type = "movie", genre = "Horror"), "title", facets, filters = true)
        assertTrue(open.any { it.kind == "genre" && it.value == "Horror" && it.on })
        assertTrue(open.any { it.kind == "type" && it.value == "movie" && it.on })
        assertTrue(open.any { it.kind == "sort" && it.value == "added" && !it.on })
    }

    @Test
    fun theScopeNamesItselfTheWayThePageHeaderSaysIt() {
        assertEquals("Horror · Films", OdNav.scopeTitle(RailScope(type = "movie", genre = "Horror")))
        assertEquals("1990s", OdNav.scopeTitle(RailScope(decade = 1990)))
        assertEquals("Everything", OdNav.scopeTitle(RailScope()))
    }

    @Test
    fun aSeriesFlattensItsSeasonsIntoOneListOfEpisodes() {
        val show = ShowPage(
            id = 9, title = "Severance",
            seasons = listOf(
                Season(1, listOf(Episode(id = 41, season = 1, episode = 1), Episode(id = 42, season = 1, episode = 2))),
                Season(2, listOf(Episode(id = 51, season = 2, episode = 1))),
            ),
        )
        assertEquals(listOf(41, 42, 51), OdNav.flatEpisodes(show).map { it.id })
    }
}
