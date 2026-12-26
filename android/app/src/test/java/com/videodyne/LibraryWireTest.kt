package com.videodyne

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The library's answers, read from the shapes `docs/API.md` documents for them: `/api/ondemand` and its
 * `/rows` screen, one series, one verdict and one place. Every field a client may not need is defaulted, so
 * a server that leaves one out has to decode rather than throw - the rule `docs/CLIENTS.md` asks of both
 * flavours, and the reason each case below carries a payload with keys missing rather than a fixture that
 * happens to be complete.
 */
class LibraryWireTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    @Test
    fun theRailsDecodeWithTheirScopeAndChips() {
        val text = """{"screen":"movies","now":1764979200,"year":2026,"rows":[
            {"id":"added","title":"Recently added","kind":"added","scope":{"type":"movie","sort":"added"},"total":2,"items":[
              {"key":"m1","kind":"movie","id":1,"title":"Dune: Part Two","year":2024,"genres":["Science Fiction"],"runtime":9960,"episodes":0,"newest":1,"posterId":1},
              {"key":"m2","kind":"movie","id":2,"title":"Heat","year":1995,"genres":["Crime"],"runtime":10200,"episodes":0,"newest":2,"posterId":null}]},
            {"id":"continue","title":"Continue watching","kind":"continue","scope":{"type":"movie"},"total":1,"items":[
              {"key":"c3","kind":"movie","id":3,"title":"Sicario","year":2015,"genres":[],"runtime":7260,"episodes":0,"newest":0,"posterId":3,"position":842.0,"duration":7260.0,"updated":1764970000}]}],
          "facets":{"genre":[{"name":"Crime","n":1}],"year":[{"year":1995,"n":1}],"type":{"movie":2,"series":0}}}"""
        val page = json.decodeFromString<Rows>(text)
        assertEquals("movies", page.screen)
        assertEquals(2026, page.year)
        assertEquals(2, page.rows.size)
        assertEquals(2, page.rows[0].total)
        // the scope is what a See all opens: the type first, and the ordering when the rail has one
        assertEquals("movie", page.rows[0].scope.type)
        assertEquals("added", page.rows[0].scope.sort)
        assertNull(page.rows[1].scope.sort)
        assertNull(page.rows[0].items[1].posterId) // a file that carries no art of its own
        // a Continue watching tile is one **file**, so it carries the place and the file's own numbers
        val resumed = page.rows[1].items[0]
        assertEquals(842.0, resumed.position!!, 0.0)
        assertEquals(7260.0, resumed.duration!!, 0.0)
        assertEquals(1764970000L, resumed.updated)
        // the chips are counted for a grid behind a See all, so they arrive with the screen
        assertEquals(2, page.facets.type.movie)
        assertEquals("Crime", page.facets.genre[0].name)
        assertEquals(1995, page.facets.year[0].year)
    }

    @Test
    fun aCataloguePageDecodesWhenTheServerLeavesFieldsOut() {
        val text = """{"items":[
            {"key":"s9","kind":"series","id":9,"title":"Severance","genres":["Drama"],"runtime":7440,"episodes":3,"newest":42,"posterId":41},
            {"key":"m1","kind":"movie","id":1,"title":"Untitled"}],
          "total":2,"sort":"title","type":"all","offset":0,"limit":200,
          "facets":{"genre":[{"name":"Drama","n":1}],"year":[],"type":{"movie":1,"series":1}}}"""
        val page = json.decodeFromString<Catalogue>(text)
        assertEquals(2, page.total)
        assertEquals(200, page.limit)
        assertEquals("all", page.type)
        // a series is one tile, and it counts what it folded in
        assertEquals(3, page.items[0].episodes)
        assertEquals(42, page.items[0].newest)
        assertNull(page.items[0].year)     // the server's null survives as null
        assertNull(page.items[0].position) // a catalogue tile has no place in it
        // the second tile names nothing but the keys every tile carries
        assertEquals("m1", page.items[1].key)
        assertEquals(0, page.items[1].episodes)
        assertEquals(0, page.items[1].runtime)
        assertEquals(0, page.items[1].newest)
        assertEquals(emptyList<String>(), page.items[1].genres)
        assertNull(page.items[1].posterId)
        assertEquals(1, page.facets.type.series)
        assertEquals(emptyList<YearCount>(), page.facets.year)
    }

    @Test
    fun aSeriesPageKeepsItsSeasonsAndEpisodesInOrder() {
        val text = """{"id":9,"title":"Severance","plot":"","year":2022,"rating":8.7,"mpaa":"TV-MA",
          "genres":["Drama"],"studios":["Apple TV+"],"episodes":2,"posterId":41,"seasons":[
            {"season":1,"episodes":[
              {"id":41,"title":"Good News About Hell","plot":"","year":2022,"rating":8.6,"mpaa":"TV-MA","runtime":3420,"season":1,"episode":1,"aired":"2022-02-18"},
              {"id":42,"title":"Half Loop","plot":"","year":2022,"rating":8.4,"mpaa":"TV-MA","runtime":3300,"season":1,"episode":2,"aired":"2022-02-18"}]}]}"""
        val page = json.decodeFromString<ShowPage>(text)
        assertEquals("Severance", page.title)
        assertEquals(2, page.episodes)
        assertEquals(41, page.posterId) // an item id, because /api/art/:id is item-keyed
        assertEquals(1, page.seasons.size)
        assertEquals(1, page.seasons[0].season)
        assertEquals(listOf(1, 2), page.seasons[0].episodes.map { it.episode })
        assertEquals(3420, page.seasons[0].episodes[0].runtime)
        assertEquals("2022-02-18", page.seasons[0].episodes[1].aired)
    }

    @Test
    fun aVerdictAndAPlaceDecodeFromBothAnswers() {
        val verdict = json.decodeFromString<Verdict>("""{"id":7,"mode":"direct","duration":6300.0}""")
        assertEquals(7, verdict.id)
        assertEquals("direct", verdict.mode)
        assertEquals(6300.0, verdict.duration!!, 0.0)
        // the read: the stored place, with a duration only once one has been reported
        val read = json.decodeFromString<Place>("""{"item":7,"position":0.0,"duration":null,"done":false}""")
        assertEquals(7, read.item)
        assertEquals(0.0, read.position, 0.0)
        assertNull(read.duration)
        assertFalse(read.done)
        // the write: the server's answer for the same row, which names no item
        val written = json.decodeFromString<Place>("""{"ok":true,"position":6100.0,"done":true}""")
        assertTrue(written.ok)
        assertTrue(written.done) // past 95% of the length the file counts as finished
        assertEquals(6100.0, written.position, 0.0)
        assertEquals(0, written.item)
    }

    @Test
    fun anItemDetailCarriesItsShowWhenTheServerSaysSo() {
        val text = """{"id":42,"title":"Half Loop","artist":"","album":"","showTitle":"Severance","plot":"","year":2022,
          "rating":8.4,"mpaa":"TV-MA","runtime":3300,"season":1,"episode":2,"aired":"2022-02-18",
          "actors":[{"name":"Adam Scott","role":"Mark"}],"genres":["Drama"],"studios":["Apple TV+"],"showId":9,"kind":"episode"}"""
        val detail = json.decodeFromString<ItemDetail>(text)
        assertEquals(9, detail.showId)
        assertEquals("episode", detail.kind)
        assertEquals(3300, detail.runtime)
        assertEquals("Adam Scott", detail.actors[0].name)
        // a server from before these keys answered has to decode rather than throw, so a sheet still offers
        // what the item itself supports
        val older = json.decodeFromString<ItemDetail>("""{"id":7,"title":"Heat","year":1995}""")
        assertNull(older.showId)
        assertEquals("", older.kind)
        assertEquals(0, older.runtime) // absent, and not a length: 0 is what "no runtime" has always meant here
        assertEquals(emptyList<Actor>(), older.actors)
        assertEquals(emptyList<String>(), older.studios)
    }

    @Test
    fun anAiringAnswersWhetherABreakMayBeCut() {
        // `src/skip.js`: `canSkip` is the whole verdict, and `break` is a Kotlin keyword, hence the serial name
        val text = """{"now":1764979200,"kind":"ad","adsOn":true,
          "break":{"start":1764979100.0,"end":1764979220.0,"endsIn":18.0},"canSkip":true}"""
        val airing = json.decodeFromString<Airing>(text)
        assertEquals("ad", airing.kind)
        assertTrue(airing.adsOn)
        assertTrue(airing.canSkip)
        assertEquals(18.0, airing.adBreak!!.endsIn, 0.0)
        // a programme, or a server that sends no break at all, has nothing to cut
        val quiet = json.decodeFromString<Airing>("""{"now":1764979200,"kind":"content","adsOn":true,"break":null,"canSkip":false}""")
        assertFalse(quiet.canSkip)
        assertNull(quiet.adBreak)
        val older = json.decodeFromString<Airing>("""{"now":1764979200}""") // a server from before the route
        assertFalse(older.canSkip)
        assertNull(older.kind)
        assertEquals(1764979200L, older.now)
    }

    @Test
    fun theWatchlistDecodesAsTheHouseholdsSavedTitles() {
        // `GET /api/ondemand/watchlist` (src/ondemand.js): newest save first, a saved thing is a catalogue
        // title, and `file` says whether the file behind it is still there. A server that answers nothing
        // decodes as an empty list rather than throwing, because the film page asks before it draws.
        val text = """{"items":[
            {"key":"w7","kind":"movie","id":7,"title":"Heat","year":1995,"genres":["Crime"],"runtime":10200,"episodes":0,"newest":0,"posterId":7,"file":true,"added":1764970000},
            {"key":"w42","kind":"episode","id":42,"title":"Half Loop","showTitle":"Severance","season":1,"episode":2,"year":2022,"genres":[],"runtime":3300,"episodes":0,"newest":0,"posterId":null,"file":false,"added":1764960000}],
          "total":2}"""
        val list = json.decodeFromString<Watchlist>(text)
        assertEquals(2, list.total)
        assertEquals("Heat", list.items[0].title)
        assertEquals("Severance", list.items[1].showTitle)
        assertNull(list.items[1].posterId) // art belongs to the show, which the list does not carry
        assertEquals(emptyList<CatalogueRow>(), json.decodeFromString<Watchlist>("{}").items)
        assertTrue(WatchRules.saved(list, 7))
        assertFalse(WatchRules.saved(list, 8))
        assertEquals("Remove from Watchlist", WatchRules.label(saved = true))
        assertEquals("Add to Watchlist", WatchRules.label(saved = false))
        // the two routes the web page uses: a POST with the item, a DELETE with the item in the query
        val api = Api("192.168.1.110:8420", "s3cr3t")
        assertEquals("/api/ondemand/watchlist", api.watchlistUrl())
        assertEquals("/api/ondemand/watchlist?viewer=abc", api.watchlistUrl("abc"))
        assertEquals("/api/ondemand/watchlist?item=7", api.watchlistItemUrl(7))
        assertEquals("/api/ondemand/watchlist?item=7&viewer=abc", api.watchlistItemUrl(7, "abc"))
        for (url in listOf(api.watchlistUrl(), api.watchlistItemUrl(7))) {
            assertFalse(url, url.contains("s3cr3t"))
            assertFalse(url, url.contains("key="))
        }
    }

    @Test
    fun theSearchTermIsSentTheWayTheWebBoxSendsIt() {
        // `public/ondemand.js:listUrl` puts `q` straight after the sort and before the narrowing, and the
        // catalog reads it over the title, show title, genres, cast, plot and year (src/ondemand.js:160).
        val api = Api("192.168.1.110:8420")
        assertEquals("/api/ondemand?sort=title&q=heat&offset=0&limit=200", api.ondemandUrl(q = "heat"))
        assertEquals(
            "/api/ondemand?sort=added&q=Science%20Fiction&type=movie&offset=0&limit=200",
            api.ondemandUrl(RailScope(type = "movie", sort = "added"), q = "Science Fiction"),
        )
        // an empty term is no narrowing at all: the URL a rail's See all asks is the one it always asked
        assertEquals("/api/ondemand?sort=title&offset=0&limit=200", api.ondemandUrl(q = "   "))
    }

    @Test
    fun thePadWalksEveryLetterAndBuildsTheTerm() {
        // The remote has no keyboard: a grid of letters is what it can type into. Every letter and digit has
        // a cell, the arrows stay inside the pad rather than wrapping onto a row that is not there, and the
        // one sentence an empty answer says is the web's own.
        val cells = OdNav.padRows.flatten()
        for (ch in "abcdefghijklmnopqrstuvwxyz0123456789".toCharArray()) {
            assertTrue("the pad cannot type $ch", cells.contains(ch.toString()))
        }
        assertTrue(cells.contains("Space"))
        assertTrue(cells.contains("Del"))
        assertTrue(cells.contains("Clear"))
        assertTrue(cells.contains("Search"))
        // a term is written one cell at a time, and a cell that means something edits it
        var term = ""
        for (key in listOf("h", "e", "a", "t", "Space", "2")) term = OdNav.padPress(term, key)
        assertEquals("heat 2", term)
        assertEquals("heat ", OdNav.padPress(term, "Del"))
        assertEquals("", OdNav.padPress(term, "Clear"))
        assertEquals("heat 2", OdNav.padPress(term, "Search")) // Go keeps the term; the grid asks for it
        assertTrue(term.isNotBlank())
        // the cursor stops at the pad's own edges, and a short last row clamps the column instead of leaving it
        assertEquals(0, OdNav.padStep(SearchPad(0, 0), -1, 0).col)
        assertEquals(0, OdNav.padStep(SearchPad(0, 0), 0, -1).row)
        val last = OdNav.padRows.lastIndex
        assertEquals(last, OdNav.padStep(SearchPad(last, 0), 0, 1).row)
        assertEquals(OdNav.padRows[last].lastIndex, OdNav.padStep(SearchPad(last, OdNav.padRows[last].lastIndex), 1, 0).col)
        assertEquals("Nothing matches \"heat\".", OdNav.noMatches("heat"))
    }

    @Test
    fun theWatchlistTheAppsWriteIsTheHouseholds() {
        // `src/ondemand.js:451`: one household, one list. The rails already draw that list - `rows` folds
        // `watchlistOf(house)` on every screen - so a client that read and wrote a list filed under its own
        // install id answered its own button and no shelf anywhere. Both apps write the list the rail draws.
        assertEquals("house", WatchRules.HOUSEHOLD)
        val api = Api("192.168.1.110:8420", "s3cr3t")
        // the route's own default and the household's name are the same list
        assertEquals("/api/ondemand/watchlist", api.watchlistUrl())
        assertEquals("/api/ondemand/watchlist?viewer=house", api.watchlistUrl(WatchRules.HOUSEHOLD))
        assertEquals("/api/ondemand/watchlist?item=7&viewer=house", api.watchlistItemUrl(7, WatchRules.HOUSEHOLD))
        // and a viewer who names themselves still writes their own list, which is not the shelf
        assertEquals("/api/ondemand/watchlist?viewer=abc", api.watchlistUrl("abc"))
    }

    @Test
    fun thePhoneSearchNarrowsTheRailsToTheTitlesItNames() {
        // A phone has no grid to narrow with the catalog's `q`, so the field over the rails narrows what is
        // already drawn: the same words the web box searches - a title, its show, its genres, its year - and
        // every word of the term has to land in one of them, which is how the catalog reads `q` too.
        val page = json.decodeFromString<Rows>(
            """{"screen":"home","rows":[
              {"id":"added","title":"Recently added","kind":"added","items":[
                {"key":"m1","kind":"movie","id":1,"title":"Heat","year":1995,"genres":["Crime"]},
                {"key":"m2","kind":"movie","id":2,"title":"Dune: Part Two","year":2024,"genres":["Science Fiction"]}]},
              {"id":"tv","title":"TV Shows","kind":"series","items":[
                {"key":"e9","kind":"episode","id":9,"title":"Half Loop","showTitle":"Severance","season":1,"episode":2}]}]}""",
        )
        // no term is no narrowing at all: the rails are the server's, in its order and with its titles
        assertEquals(2, OdNav.shelves(page.rows, "").size)
        assertEquals(listOf("Recently added", "TV Shows"), OdNav.shelves(page.rows, "   ").map { it.title })
        assertEquals(2, OdNav.shelves(page.rows, "").first().items.size)
        // a title narrows the rails to itself, and a rail left with nothing is not drawn at all
        val heat = OdNav.shelves(page.rows, "heat")
        assertEquals(1, heat.size)
        assertEquals("Heat", heat[0].items.single().title)
        // an episode is found by its show, and a film by its year or a genre
        assertEquals("Half Loop", OdNav.shelves(page.rows, "SEVERANCE")[0].items.single().title)
        assertEquals("Heat", OdNav.shelves(page.rows, "1995")[0].items.single().title)
        assertEquals("Dune: Part Two", OdNav.shelves(page.rows, "fiction")[0].items.single().title)
        // every word has to land: one that matches nothing in the same title is no match
        assertTrue(OdNav.shelves(page.rows, "heat 2001").isEmpty())
        assertTrue(OdNav.shelves(page.rows, "zzz").isEmpty())
        assertEquals("Nothing matches \"zzz\".", OdNav.noMatches("zzz"))
    }

    @Test
    fun aRuntimeThatIsNotWholeDecodesInWholeSeconds() {
        // `items.runtime` is REAL (`src/db.js:40`): the probe stores the 6087.518 seconds ffprobe measured, and
        // a series sums its episodes into 60870.21000000001. Reading either as an Int used to refuse the whole
        // payload instead of one field, so the library screen drew no rails at all on a Fire TV.
        val text = """{"screen":"home","now":1764979200,"year":2026,"rows":[
            {"id":"added","title":"Recently added","kind":"added","scope":{},"total":2,"items":[
              {"key":"s1","kind":"series","id":1,"title":"Drift","runtime":60870.21000000001,"episodes":9},
              {"key":"m2","kind":"movie","id":2,"title":"Arrival","runtime":6087.518}]}],
          "facets":{"genre":[],"year":[],"type":{"movie":1,"series":1}}}"""
        val page = json.decodeFromString<Rows>(text)
        assertEquals(60870, page.rows[0].items[0].runtime)
        assertEquals(6088, page.rows[0].items[1].runtime)
        // a series page and an item's own page carry the same column, and a sheet is a screen too
        assertEquals(1835, json.decodeFromString<Episode>("""{"id":7,"title":"Pilot","runtime":1834.518}""").runtime)
        assertEquals(1835, json.decodeFromString<ItemDetail>("""{"id":7,"title":"Pilot","runtime":1834.518}""").runtime)
    }
}
