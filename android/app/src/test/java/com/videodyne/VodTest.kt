package com.videodyne

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The file beside the live path (`58-anod/03-a3`): which rung a mode plays, what a pipe's offset does to the
 * film's own clock, when a place is written, and when one is worth resuming. All of it is pure arithmetic,
 * so it is held here rather than on a Fire TV that would have to play a real film to prove the same thing.
 */
class VodTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    @Test
    fun theDirectRungFetchesTheFileAndNeedsNoPosition() {
        assertEquals("/vod/42/file", VodRules.path(42, "direct", 0))
        // a direct file is seeked by the player itself, so the position is not in the URL
        assertEquals("/vod/42/file", VodRules.path(42, "direct", 600))
        assertEquals(0.0, VodRules.base("direct", 600), 0.0)
    }

    @Test
    fun aPipeCarriesItsStartPositionAndCountsFromIt() {
        assertEquals("/vod/42/stream?pos=600", VodRules.path(42, "remux", 600))
        assertEquals("/vod/42/stream?pos=0", VodRules.path(42, "transcode", 0))
        assertEquals(600.0, VodRules.base("remux", 600), 0.0)
        // the film's place is the offset it was asked for plus the player's clock, which restarts at zero
        assertEquals(630.5, VodRules.position(600.0, 30_500), 0.0)
        assertEquals(30.5, VodRules.position(0.0, 30_500), 0.0)
    }

    @Test
    fun aPlaceIsWrittenEveryTenSecondsAndNotBefore() {
        assertFalse(VodRules.periodAt(609.0, 600.0))
        assertTrue(VodRules.periodAt(610.0, 600.0))
        assertTrue(VodRules.periodAt(645.0, 600.0)) // a tick that arrives late still writes
    }

    @Test
    fun aFileIsFinishedAtNinetyFivePercentOfItsLength() {
        assertFalse(VodRules.done(5699.0, 6000.0))
        assertTrue(VodRules.done(5700.0, 6000.0))
        assertFalse(VodRules.done(100.0, 0.0)) // no length known: nothing is finished
    }

    @Test
    fun onlyAPlaceWorthResumingIsOffered() {
        assertFalse(VodRules.resumable(0.0, 6000.0))
        assertFalse(VodRules.resumable(4.0, 6000.0))    // the beginning dressed up as a resume
        assertTrue(VodRules.resumable(842.0, 7260.0))
        assertFalse(VodRules.resumable(5997.0, 6000.0)) // the end dressed up as a resume
        assertEquals(842.0, VodRules.resumeAt(842.0, 7260.0), 0.0)
        assertEquals(0.0, VodRules.resumeAt(2.0, 7260.0), 0.0)
        assertEquals("Resume at 14:02", VodRules.resumeLabel(842.0, 7260.0))
        assertEquals("Play from beginning", VodRules.resumeLabel(0.0, 7260.0))
    }

    @Test
    fun aClockReadsHoursOnlyWhenThereAreAny() {
        assertEquals("0:00", VodRules.clock(0.0))
        assertEquals("0:59", VodRules.clock(59.4))
        assertEquals("2:05", VodRules.clock(125.0))
        assertEquals("1:02:03", VodRules.clock(3723.0))
        assertEquals("0:00", VodRules.clock(Double.NaN))
        assertEquals("0:00", VodRules.clock(-5.0))
    }

    @Test
    fun aFilesTracksDecodeAndTheMenuAsksThePipeForOne() {
        // `GET /vod/:id/tracks` (src/vod.js:tracksFor): the audio streams the probe found, the subtitles a
        // client may draw itself (sidecars first, then embedded text), and the pair the server would have chosen.
        val text = """{"id":42,
          "audio":[{"index":0,"lang":"eng","title":"Main","codec":"aac","default":true,"forced":false},
                    {"index":1,"lang":"fre","title":"Dubbed","codec":"aac","default":false,"forced":false}],
          "subs":[{"index":0,"source":"sidecar","lang":"eng","title":"Heat.en.srt","codec":"srt","forced":false,"default":false,"url":"/vod/42/subtitles/sidecar/0.vtt"},
                  {"index":1,"source":"embedded","lang":"eng","title":"English SDH","codec":"subrip","forced":false,"default":false,"url":"/vod/42/subtitles/embedded/1.vtt"}],
          "defaults":{"audio":0,"sub":0}}"""
        val tracks = json.decodeFromString<Tracks>(text)
        assertEquals(2, tracks.audio.size)
        assertEquals("fre", tracks.audio[1].lang)
        assertEquals("embedded", tracks.subs[1].source)
        assertEquals(0, tracks.defaults.audio)
        assertEquals(0, tracks.defaults.sub)
        assertEquals("/vod/42/tracks", VodRules.tracksPath(42))
        // a pipe is re-asked for the chosen audio at the place it left, and `subs=off` says this client draws
        // the subtitle itself - the one thing that keeps a burned-in default from covering the chosen one
        assertEquals("/vod/42/stream?pos=600&audio=1&subs=off", VodRules.streamPath(42, 600, audio = 1, noBurn = true))
        assertEquals("/vod/42/stream?pos=0&audio=0&subs=off", VodRules.streamPath(42, 0, audio = 0, noBurn = true))
        // a menu can ask for no audio in particular, and then the URL is the one the pipe always took
        assertEquals("/vod/42/stream?pos=600", VodRules.streamPath(42, 600))
        // a subtitle is a WebVTT file whose cues a pipe's zero-based clock shifts by the resume point
        assertEquals("/vod/42/subtitles/sidecar/0.vtt", VodRules.subtitlePath(tracks.subs[0], 0.0))
        assertEquals("/vod/42/subtitles/sidecar/0.vtt?pos=600", VodRules.subtitlePath(tracks.subs[0], 600.0))
        assertEquals("Main · eng", VodRules.trackLabel(tracks.audio[0]))
        assertEquals("Track 2", VodRules.trackLabel(Track(index = 1))) // the web numbers streams from one
    }

    @Test
    fun theChoiceCarriesIntoTheNextEpisodeByWhatTheTrackIs() {
        // `public/ondemand.js:carryTracks`: a re-encode reorders streams, so the choice travels by language
        // and title rather than by index; a subtitle the next file does not carry reads as Off.
        val prev = json.decodeFromString<Tracks>("""{"id":1,
          "audio":[{"index":0,"lang":"eng","title":"Main"},{"index":1,"lang":"fre","title":"Dubbed"}],
          "subs":[{"index":0,"source":"embedded","lang":"eng","title":"SDH","url":"/vod/1/subtitles/embedded/0.vtt"}],
          "defaults":{"audio":0,"sub":0}}""")
        // the next file has the same two audio tracks in the other order, and no subtitle
        val next = Tracks(
            id = 2,
            audio = listOf(Track(0, "fre", "Dubbed"), Track(1, "eng", "Main")),
            defaults = TrackDefaults(audio = 0, sub = null),
        )
        val carried = VodRules.carryTracks(prev, TrackSel(audio = 1, sub = 0), next)
        assertEquals(0, carried.audio) // Dubbed, found by language and title rather than by index 1
        assertNull(carried.sub)        // the chosen subtitle is not in the next file: Off, not the wrong track
        // a next file with no answer at all still yields a playable pair
        assertEquals(TrackSel(0, null), VodRules.carryTracks(prev, TrackSel(1, 0), null))
        assertEquals(TrackSel(1, null), VodRules.carryTracks(prev, TrackSel(1, 0), Tracks(id = 3, audio = listOf(Track(0, "eng"), Track(1, "deu")))))
    }

    @Test
    fun anEpisodeThatEndsKnowsTheOneAfterIt() {
        // `public/ondemand.js:nextEpisode`: the series' own order, the flat list the page draws. A film and
        // the last episode of the last season have no next one, and neither has an id the series does not hold.
        val show = json.decodeFromString<ShowPage>("""{"id":9,"title":"Severance","seasons":[
          {"season":1,"episodes":[{"id":41,"title":"Good News About Hell","season":1,"episode":1},
                                    {"id":42,"title":"Half Loop","season":1,"episode":2}]},
          {"season":2,"episodes":[{"id":51,"title":"Hello, Ms. Cobel","season":2,"episode":1}]}]}""")
        assertEquals(3, Episodes.flat(show).size)
        assertEquals(42, Episodes.after(show, 41)?.id)
        assertEquals(51, Episodes.after(show, 42)?.id) // the last episode of one season is not the last of the series
        assertNull(Episodes.after(show, 51))          // the last episode draws nothing
        assertNull(Episodes.after(show, 999))         // an id the series does not hold is not a door either
        assertNull(Episodes.after(null, 41))          // a film has no series behind it
        assertEquals("S2E1 · Hello, Ms. Cobel", Episodes.name(Episodes.after(show, 42)!!))
        assertEquals("Untitled", Episodes.name(Episode(id = 7)))
    }

    @Test
    fun theMenuNumbersOffAsTheFirstSubtitleCellAndNamesEachTrack() {
        // The web's CC menu lists Off, then the subtitles, and a phone draws the same list as rows a thumb
        // taps, so the cell a tap lands on has to mean the same track a remote's cursor would take.
        assertEquals(0, VodRules.cellForSub(null))
        assertEquals(1, VodRules.cellForSub(0))
        assertEquals(3, VodRules.cellForSub(2))
        assertNull(VodRules.subForCell(0, 3))   // Off
        assertEquals(0, VodRules.subForCell(1, 3))
        assertEquals(2, VodRules.subForCell(3, 3))
        // a file that names no subtitle, or a cell past the list, is Off and the last track - never an index
        // the player would have to refuse
        assertNull(VodRules.subForCell(2, 0))
        assertEquals(2, VodRules.subForCell(9, 3))
        // the two labels the rows carry: a subtitle by its title and language, an audio stream the same way
        assertEquals("English SDH · eng", VodRules.subLabel(SubTrack(title = "English SDH", lang = "eng"), 0))
        assertEquals("Track 2", VodRules.subLabel(SubTrack(), 1))
        assertEquals("Track 2", VodRules.trackLabel(Track(index = 1)))
    }

    @Test
    fun anEndedEpisodeOffersTheOneAfterItOnceAndOnlyOnce() {
        // The end of an episode draws a card naming the next one, over the stopped picture. A film and the
        // last episode of a series draw nothing, and the player reporting ENDED again for a file whose card
        // was already answered - a seek back to the end, a source re-opened at the same place - does not ask a
        // second time. Nothing plays by itself: the card waits for the answer it is.
        val show = json.decodeFromString<ShowPage>(
            """{"id":9,"title":"Severance","seasons":[
              {"season":1,"episodes":[{"id":41,"title":"Good News About Hell","season":1,"episode":1},
                                        {"id":42,"title":"Half Loop","season":1,"episode":2}]}]}""",
        )
        val next = Episodes.after(show, 41)!!
        assertEquals(42, UpNext.card(41, next, null)?.id)
        assertNull(UpNext.card(41, next, 41))      // the same file does not ask twice
        assertNull(UpNext.card(41, null, null))    // a film, and the last episode of a series, draw nothing
        assertNull(UpNext.card(0, next, null))     // and nothing on screen names nothing
        assertEquals(42, UpNext.card(41, next, 42)?.id) // an offer made for another file does not stand in the way
        assertNull(UpNext.card(42, Episodes.after(show, 42), 41)) // the last episode names nothing
    }

    @Test
    fun aResumeBarDividesOnlyByALengthItHas() {
        assertEquals(0.5, VodRules.fraction(300.0, 600.0), 0.001)
        assertEquals(0.0, VodRules.fraction(300.0, 0.0), 0.0)
        assertEquals(1.0, VodRules.fraction(900.0, 600.0), 0.0)
        assertEquals(0.0, VodRules.fraction(0.0, 600.0), 0.0)
    }
}
