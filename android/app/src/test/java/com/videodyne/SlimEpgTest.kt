package com.videodyne

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/** The server's compact guide feed (?slim=1) leaves out empty fields; the app must read it exactly like the full one. */
class SlimEpgTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    @Test
    fun slimEntriesDecodeWithDefaults() {
        val text = """{"now":1.0,"from":0.0,"to":10.0,"programmes":{"3":[
            {"id":214,"item":14,"start":100.0,"end":200.0,"title":"Scary Nights","subtitle":"Ep","season":1,"episode":2,"year":2016,"mpaa":"TV-MA","genres":["Horror"]},
            {"id":-1,"item":0,"start":0.0,"end":7200.0,"title":"BBC News","subtitle":"Live","plot":"Live stream."}]}}"""
        val list = json.decodeFromString<EpgResponse>(text).programmes["3"]!!
        assertEquals("Scary Nights", list[0].title)
        assertEquals(2, list[0].episode)
        assertNull(list[0].plot)
        assertFalse(list[0].movie)
        assertEquals(listOf("Horror"), list[0].genres)
        assertEquals("Live stream.", list[1].plot)
        assertEquals(emptyList<String>(), list[1].genres)
        assertNull(list[1].year)
    }

    @Test
    fun aMusicEntryCarriesItsTracksAndTheBandDrawsThem() {
        // `src/guide.js:guideEntry`: a music or radio entry answers `trk` as `[start, end, title, item]` per
        // track, and the web's band draws one box per song at 24 px a minute over `now - 15m ... now + 2h`,
        // a programme with no list falling back to its own half-hour box (`public/guideband.js`).
        val text = """{"now":1000.0,"programmes":{"5":[{"id":77,"item":900,"start":900.0,"end":2700.0,
          "title":"Midnight Gold","subtitle":"A track","trk":[[900,1080,"Al Green — Let's Stay Together",900],
                                                              [1080,1320,"Nina Simone — Feeling Good",901]]}]}}"""
        val p = json.decodeFromString<EpgResponse>(text).programmes["5"]!![0]
        val tracks = MusicBand.tracks(p)
        assertEquals(2, tracks.size)
        assertEquals(1080.0, tracks[1].start, 0.0)
        assertEquals("Nina Simone — Feeling Good", tracks[1].title)
        assertEquals(901, tracks[1].item)
        // a window clips a box that started before it, and drops one that ended before it
        val cells = MusicBand.cells(p, 1000.0, 2000.0)
        assertEquals(2, cells.size)
        assertEquals(1000.0, cells[0].start, 0.0)
        assertEquals(1080.0, cells[0].end, 0.0)
        assertEquals(1320.0, cells[1].end, 0.0)
        // no track list at all is the programme's own half-hour box, never a blank row
        val bare = json.decodeFromString<Programme>("""{"id":78,"item":901,"start":1200.0,"end":3000.0,"title":"Jazz Hour"}""")
        assertEquals(1, MusicBand.cells(bare, 1000.0, 4000.0).size)
        assertEquals(1200.0, MusicBand.cells(bare, 1000.0, 4000.0)[0].start, 0.0)
        // the band's channels are the medium the filter chips call music and radio, `medium || kind`
        val chans = listOf(Channel(1, "TV", kind = "tv"), Channel(2, "Radio", kind = "radio"), Channel(3, "Videos", kind = "live", medium = "music"))
        assertEquals(listOf(2, 3), MusicBand.channels(chans).map { it.id })
        assertEquals(24.0, MusicBand.PX, 0.0)
        assertEquals(900.0, MusicBand.BEFORE, 0.0)
        assertEquals(7200.0, MusicBand.AFTER, 0.0)
        assertEquals(900.0, MusicBand.TICK, 0.0)
    }

    @Test
    fun aRotationSaysWhichTrackIsOnAirAndWhichOneFollows() {
        // A music or radio programme is half an hour of tracks (`src/guide.js:guideEntry` answers `trk` as
        // [start, end, title, item]), and both surfaces name the one playing rather than the half hour: the
        // television's banner and the phone's pane read the same two answers.
        val text = """{"now":1000.0,"programmes":{"5":[{"id":77,"item":900,"start":900.0,"end":2700.0,
          "title":"Midnight Gold","trk":[[900,1080,"Al Green - Let's Stay Together",900],
                                            [1080,1320,"Nina Simone - Feeling Good",901]]}]}}"""
        val p = json.decodeFromString<EpgResponse>(text).programmes["5"]!![0]
        assertEquals("Al Green - Let's Stay Together", MusicBand.current(p, 1000.0)?.title)
        assertEquals(900, MusicBand.current(p, 1000.0)?.item)
        assertEquals(1080.0, MusicBand.next(p, 1000.0)?.start ?: -1.0, 0.0)
        assertEquals("Nina Simone - Feeling Good", MusicBand.next(p, 1000.0)?.title)
        // a moment before the first track, and the end of the last one, name nothing rather than the wrong song
        assertNull(MusicBand.current(p, 800.0))
        assertNull(MusicBand.next(p, 1300.0))
        // a programme with no list at all has no track: the screens fall back to the programme's own title
        val bare = json.decodeFromString<Programme>("""{"id":78,"item":901,"start":1200.0,"end":3000.0,"title":"Jazz Hour"}""")
        assertNull(MusicBand.current(bare, 1500.0))
        assertNull(MusicBand.next(bare, 1500.0))
        // and the band's own medium rule still says what a rotation is
        assertEquals("radio", MusicBand.medium(Channel(2, "Radio", kind = "radio")))
    }

    @Test
    fun fullEntriesStillDecode() {
        val text = """{"now":1.0,"programmes":{"7":[{"id":1,"item":2,"start":0.0,"end":60.0,"movie":true,"title":"A Film","subtitle":"","season":null,"episode":null,"year":1999,"plot":"Plot","rating":null,"mpaa":"","genres":[]}]}}"""
        val p = json.decodeFromString<EpgResponse>(text).programmes["7"]!![0]
        assertEquals(true, p.movie)
        assertEquals("Plot", p.plot)
        assertNull(p.rating)
    }
}
