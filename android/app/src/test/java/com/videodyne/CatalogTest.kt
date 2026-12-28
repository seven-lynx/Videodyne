package com.videodyne

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The bundled catalog and the one schedule over it, proven with no device and no player.
 *
 * The file read here is the shipped `assets/catalog.json` (a test resource source, so the test reads the
 * same bytes the APK carries), and the fixture is the same `test/fixtures/catalog-airing.json` the
 * generator's Node test reads - one set of cases, two implementations, so the phone and a future client
 * cannot disagree about what a channel is playing.
 */
class CatalogTest {
    private fun text(name: String): String =
        checkNotNull(javaClass.getResource("/$name")) { "the test classpath has no $name" }.readText()

    private val file = Catalog.parse(text("catalog.json"))
    private val fixture = Json.parseToJsonElement(text("catalog-airing.json")).jsonObject

    private fun fixturePack(): CatalogPack {
        val runtimes = fixture.getValue("runtimes").jsonArray.map { it.jsonPrimitive.int }
        return CatalogPack(
            id = "fixture", name = "Fixture", type = "movies", basis = "pd-us", source = "https://archive.org/details/fixture",
            items = runtimes.mapIndexed { i, runtime -> CatalogItem(id = "i$i", file = "f.mp4", runtime = runtime, title = "t$i") },
        )
    }

    @Test
    fun theFileCarriesThePinnedEpochAndTheCountsItWrote() {
        assertEquals(Catalog.SCHEMA, file.schema)
        assertEquals(1_767_225_600.0, file.epoch, 0.0) // 2026-01-01T00:00:00Z, the instant every client counts from
        assertEquals(file.packs, file.channels.size)
        assertEquals(21, file.packs) // the archive.org packs; the twenty-one live ones need yt-dlp and are not here
        assertEquals(383, file.items)
        assertEquals(file.items, file.channels.sumOf { it.items.size })
    }

    @Test
    fun everyChannelIsOneAPlayerCanDrawAndNothingThatNeedsAServer() {
        for (p in file.channels) {
            assertTrue("${p.id}: no name", p.name.isNotBlank())
            assertTrue("${p.id}: not an archive.org pack", p.source.startsWith("https://archive.org/"))
            assertNotEquals("${p.id} is a live pack, which needs yt-dlp", "live", p.type)
            assertTrue("${p.id}: no rows", p.items.isNotEmpty())
            for (it in p.items) {
                assertTrue("${p.id}: an item id is one path segment", it.id.isNotBlank() && !it.id.contains('/'))
                assertTrue("${p.id}/${it.id}: a runtime in whole seconds", it.runtime > 0)
                assertTrue("${p.id}/${it.id}: a title", it.title.isNotBlank())
            }
        }
    }

    @Test
    fun theAiringRuleIsTheSharedFixture() {
        val pack = fixturePack()
        val epoch = fixture.getValue("epoch").jsonPrimitive.double
        for (case in fixture.getValue("cases").jsonArray.map { it.jsonObject }) {
            val at = case.getValue("at").jsonPrimitive.double
            val air = checkNotNull(Catalog.airingAt(pack, at, epoch)) { "nothing on air at $at" }
            assertEquals("the wrong item is on air at $at", case.getValue("index").jsonPrimitive.int, air.index)
            assertEquals("the slot at $at starts at the wrong second", case.getValue("start").jsonPrimitive.double, air.start, 0.0)
            assertEquals("the slot at $at ends at the wrong second", case.getValue("end").jsonPrimitive.double, air.end, 0.0)
        }
    }

    @Test
    fun aFractionalSecondNamesOneItemAndOneCycleIsTheSumOfItsRuntimes() {
        val pack = CatalogPack(items = listOf(CatalogItem(runtime = 100), CatalogItem(runtime = 200)))
        assertEquals(0, Catalog.airingAt(pack, 99.999, 0.0)!!.index)
        assertEquals(1, Catalog.airingAt(pack, 100.0, 0.0)!!.index)
        assertEquals(1, Catalog.airingAt(pack, 100.999, 0.0)!!.index)
        assertEquals(300.0, Catalog.airingAt(pack, 300.0, 0.0)!!.start, 0.0)
    }

    @Test
    fun aWindowStartsWithTheSlotOnAirAndHasNoHole() {
        val pack = CatalogPack(items = listOf(CatalogItem(runtime = 600), CatalogItem(runtime = 60)))
        val from = 1_767_226_000.0
        val to = from + 14 * 3600
        val slots = Catalog.guide(CatalogFile(epoch = 0.0, channels = listOf(pack)), from, to)[1].orEmpty()
        assertTrue("the window has no cells", slots.isNotEmpty())
        assertTrue("the left edge is before the first cell", slots.first().start <= from)
        assertTrue("the right edge is past the last cell", slots.last().start < to)
        for (i in 1 until slots.size) assertEquals("the cells do not meet", slots[i - 1].end, slots[i].start, 0.0)
        for (p in slots) {
            assertEquals("a catalog row has no server item to ask about", 0, p.item)
            assertTrue("a negative id would read as nothing to ask about", p.id > 0)
        }
        // one key per cell: Compose draws a row's cells by id, and a repeat would collide
        assertEquals(slots.size, slots.map { it.id }.distinct().size)
    }

    @Test
    fun aChannelIsTheShapeTheGuideAlreadyDraws() {
        val pack = CatalogPack(id = "dragnet", name = "Dragnet", type = "tv")
        val tv = Catalog.channel(3, pack)
        assertEquals(4, tv.id)
        assertEquals(4, tv.number)
        assertEquals("tv", tv.kind)
        assertEquals("starter:dragnet", tv.key)
        assertNull("a chip per pack would sit above the rows that already name it", tv.grp)
        assertEquals("movie", Catalog.channel(0, pack.copy(type = "movies")).kind)
        assertEquals("clips", Catalog.channel(0, pack.copy(type = "clips")).kind)
        // the server files a spoken pack as a station (`src/channels.js`), so the chips and the band page find it
        assertEquals("radio", Catalog.channel(0, pack.copy(type = "talk_interviews")).kind)
        assertTrue(MusicBand.isMusic(Catalog.channel(0, pack.copy(type = "talk_interviews"))))
    }

    @Test
    fun theDownloadAddressIsEncodedAsTheServerEncodesIt() {
        assertEquals(
            "https://archive.org/download/radarmen1/radar1_512kb.mp4",
            Catalog.url(CatalogItem(id = "radarmen1", file = "radar1_512kb.mp4")),
        )
        // `src/archive.js:downloadUrl`: a space is %20, not the form encoder's `+`, and `(`/`)` are unreserved
        assertEquals(
            "https://archive.org/download/a%20b/c%20d(e).mp4",
            Catalog.url(CatalogItem(id = "a b", file = "c d(e).mp4")),
        )
        assertEquals("a!~*'()-_.", Catalog.encode("a!~*'()-_."))
        assertEquals("%2F%25", Catalog.encode("/%"))
        assertEquals("%C3%A9", Catalog.encode("\u00e9"))
    }

    @Test
    fun aPackWithNoRowsAnswersNothing() {
        assertNull(Catalog.airingAt(CatalogPack(), 100.0, 0.0))
        assertTrue(Catalog.guide(CatalogFile(channels = listOf(CatalogPack())), 0.0, 100.0)[1].orEmpty().isEmpty())
    }
}
