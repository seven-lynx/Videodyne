package com.videodyne

import java.io.IOException
import java.net.ConnectException
import java.net.URL
import java.net.UnknownHostException
import javax.net.ssl.SSLHandshakeException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    // ---- the address a viewer types ---------------------------------------------

    @Test fun theOwnersNetworkKeepsPlainHttp() {
        for (typed in listOf(
            "192.168.1.110:8420",   // a home network
            "10.1.2.3:8420",        // a private block
            "172.20.0.9:8420",      // private, upper half
            "169.254.3.4:8420",     // link-local
            "100.101.102.103:8420", // carrier-grade NAT: a VPN address, not the internet
            "127.0.0.1:8420",       // loopback
            "localhost:8420",
            "nas:8420",             // a bare name resolves on the owner's network
            "studio.local:8420",
            "[fe80::1]:8420",       // link-local, IPv6
            "[fd00::2]:8420",       // unique-local, IPv6
        )) assertEquals("http://$typed", Api.normalise(typed))
    }

    @Test fun thePublicInternetGetsHttps() {
        assertEquals("https://dvr.example.com:8443", Api.normalise("dvr.example.com:8443"))
        assertEquals("https://8.8.8.8:8420", Api.normalise("8.8.8.8:8420"))
        assertEquals("https://[2606:4700::1]:8443", Api.normalise("[2606:4700::1]:8443"))
        assertEquals("https://example.com", Api.normalise("example.com"))
        assertEquals("https://172.32.0.1:8420", Api.normalise("172.32.0.1:8420")) // just outside 172.16/12
    }

    @Test fun aTypedSchemeWins() {
        assertEquals("https://192.168.1.110:8420", Api.normalise("https://192.168.1.110:8420")) // an own TLS proxy on the LAN
        assertEquals("http://192.168.1.110:8420", Api.normalise("HTTP://192.168.1.110:8420/"))
        assertEquals("https://dvr.example.com", Api.normalise("HTTPS://dvr.example.com"))
    }

    @Test fun nothingTypedIsAnEmptyBase() {
        assertEquals("", Api.normalise(""))
        assertEquals("", Api.normalise("   "))
        assertNull(Api.parse("").refusal)
    }

    @Test fun aCleartextPublicAddressIsRefused() {
        val refused = Api.parse("http://dvr.example.com:8420")
        assertEquals(Reach.PUBLIC, refused.reach)
        assertNotNull(refused.refusal)
        assertNotNull(Api.parse("http://203.0.113.5:8420").refusal)  // a public IPv4 typed as http
        assertNull(Api.parse("https://dvr.example.com:8420").refusal) // the same host over TLS is what we ask for
        assertNull(Api.parse("http://192.168.1.110:8420").refusal)    // an own network may stay cleartext
    }

    @Test fun anotherKindOfAddressIsRefusedRatherThanGuessed() {
        // `http://` in front of these builds a URL that cannot work, so the screen says so instead
        for (typed in listOf("ftp://nas/x", "rtsp://box:554/live", "file:///sdcard/x.m3u8")) {
            val refused = Api.parse(typed)
            assertEquals(typed, "", refused.base)
            assertNotNull(typed, refused.refusal)
            assertEquals(typed, "", Api.normalise(typed))
        }
        // a bare name with a path is legitimate - a proxy that serves the guide under /videodyne
        assertEquals("http://nas/videodyne", Api.normalise("nas/videodyne"))
        assertEquals("https://dvr.example.com/videodyne", Api.normalise("dvr.example.com/videodyne"))
    }

    // ---- the key ----------------------------------------------------------------

    @Test fun theKeyTravelsAsAHeaderAndNeverInAUrl() {
        val api = Api("192.168.1.110:8420", "s3cr3t")
        assertEquals("Bearer s3cr3t", api.headers["Authorization"])
        for (url in listOf(
            api.liveUrl(7, "viewer1"), api.artUrl(42), api.vodFileUrl(42), api.vodStreamUrl(42, 600),
            api.ondemandUrl(), api.rowsUrl("movies", "viewer1"), api.placeUrl("viewer1", 42),
        )) {
            assertTrue(url, !url.contains("s3cr3t"))
            assertTrue(url, !url.contains("key="))
        }
    }

    @Test fun aBreakIsAskedForAndCutAtTheChannelsOwnAddress() {
        // the Skip Ads pill is the server's answer, but the two paths it asks are the client's own
        val api = Api("192.168.1.110:8420", "s3cr3t")
        assertEquals("/api/channels/7/airing", api.airingUrl(7))
        assertEquals("/api/channels/7/skip", api.skipUrl(7))
        assertEquals("/api/channels/7/next", api.nextUrl(7))
        for (url in listOf(api.airingUrl(7), api.skipUrl(7), api.nextUrl(7))) {
            assertTrue(url, !url.contains("s3cr3t"))
            assertTrue(url, !url.contains("key="))
        }
    }

    @Test fun theRotationSaysWhetherTheNextTrackMayBeCut() {
        // `src/skip.js:airingNow`: `canNext` is the server's whole verdict for the rotation - a track on air,
        // a music or radio channel, and at least two seconds left - and `seconds` is what a press cut.
        val text = """{"now":1764979200,"kind":"content","adsOn":true,"break":null,"canSkip":false,"canNext":true}"""
        val airing = json.decodeFromString<Airing>(text)
        assertTrue(airing.canNext)
        assertFalse(airing.canSkip)
        // a server from before the route, or a channel that is not a rotation, draws no Next song
        assertFalse(json.decodeFromString<Airing>("""{"now":1764979200,"kind":"content"}""").canNext)
        val answer = json.decodeFromString<SkipAnswer>("""{"ok":true,"seconds":84}""")
        assertTrue(answer.ok)
        assertEquals(84.0, answer.seconds, 0.0)
    }

    @Test
    fun theNextSongPillIsTheServersAnswerAndItsPressSaysWhatWasCut() {
        // `src/skip.js:airingNow`: `canNext` is the whole verdict - a music or radio rotation, a track on air
        // with time left - so the pill is drawn from it and from nothing the client measured itself.
        assertTrue(NextSong.offered(json.decodeFromString<Airing>("""{"now":1764979200,"kind":"content","canNext":true}""")))
        assertFalse(NextSong.offered(json.decodeFromString<Airing>("""{"now":1764979200,"kind":"content"}""")))
        assertFalse(NextSong.offered(null)) // no answer yet is no pill
        // what a tap reports: the seconds the cut saved, or the server's refusal - a 409 means the track was
        // already ending, the channel is not a rotation, or nobody is watching, and none of those cut anything
        assertEquals("Next song: cut 84s", NextSong.said(SkipAnswer(ok = true, seconds = 84.0)))
        assertEquals("Next song", NextSong.said(SkipAnswer(ok = true, seconds = 0.0)))
        assertEquals("The track is already ending", NextSong.said(SkipAnswer(ok = false, seconds = 0.0)))
        assertEquals("Couldn't take the next track", NextSong.said(null))
    }

    @Test fun aPausedChannelCarriesTheHoldOnItsOwnPlaylist() {
        // the server keeps a viewer for `pauseBufferMinutes` only when the request says so, and a client timer
        // dies with the screen, so the hold has to be the request itself (`src/server.js`)
        val api = Api("192.168.1.110:8420", "s3cr3t")
        assertEquals("http://192.168.1.110:8420/live/7/index.m3u8?v=viewer1&hold=1", api.holdUrl(7, "viewer1"))
        assertTrue("the hold is a different request, not the same one", api.holdUrl(7, "viewer1").startsWith(api.liveUrl(7, "viewer1")))
        assertTrue("the key still travels as a header", !api.holdUrl(7, "viewer1").contains("s3cr3t"))
    }

    @Test fun aServerWithNoPasswordSendsNoHeader() {
        assertEquals(emptyMap<String, String>(), Api("192.168.1.110:8420").headers)
    }

    // ---- the library's queries ---------------------------------------------------

    @Test fun theLibraryAsksWhatTheWebAsks() {
        // `public/ondemand.js` builds these two queries, and the app has to ask the same question with the
        // same names in the same order - or one shelf answers two clients two ways. The builders speak paths:
        // `request` is the one place that puts the base in front of them.
        val api = Api("192.168.1.110:8420")
        assertEquals("/api/ondemand?sort=title&offset=0&limit=200", api.ondemandUrl())
        assertEquals(
            "/api/ondemand?sort=added&type=movie&genre=Science%20Fiction&offset=40&limit=60",
            api.ondemandUrl(RailScope(type = "movie", sort = "added", genre = "Science Fiction"), offset = 40, limit = 60),
        )
        // a decade rail narrows by tens, and a page that asks for no limit gets the default one rather than none
        assertEquals(
            "/api/ondemand?sort=title&type=series&decade=1990&offset=0&limit=200",
            api.ondemandUrl(RailScope(type = "series", decade = 1990), limit = 0),
        )
        assertEquals("/api/ondemand/rows?screen=movies&viewer=abc-123", api.rowsUrl("movies", "abc-123"))
        assertEquals("/api/ondemand/rows?screen=home", api.rowsUrl()) // no viewer, no query
        assertEquals("/api/ondemand/progress?viewer=abc-123&item=42", api.placeUrl("abc-123", 42))
        // the player and the posters are handed a whole URL, because nobody composes one for them
        assertEquals("http://192.168.1.110:8420/vod/42/file", api.vodFileUrl(42))
    }

    @Test fun everyQueryParsesOnceTheBaseIsOnIt() {
        // What a call actually does: `request` builds `URL(base + path)`. A builder that carried the base as
        // well put it on twice - `http://192.168.1.110:8420http://192.168.1.110:8420/api/ondemand/rows?...` -
        // and the URL parser read the port as `8420http`, so the library answered `For input string: "8420http"`
        // and drew nothing. Composing the URL here is what makes that regression a red test.
        val api = Api("192.168.1.110:8420")
        for (path in listOf(
            api.ondemandUrl(), api.rowsUrl(), api.placeUrl("viewer1", 42), api.airingUrl(7), api.skipUrl(7), api.nextUrl(7),
        )) {
            assertTrue(path, path.startsWith("/api/"))
            val url = URL(api.base + path)
            assertEquals("192.168.1.110", url.host)
            assertEquals(8420, url.port)
        }
    }

    // ---- the sentence a failure shows -------------------------------------------

    @Test fun everyFailureReadsDifferently() {
        val base = "https://dvr.example.com:8420"
        val wrongKey = Api.describe(HttpStatus(401), base)
        val certificate = Api.describe(SSLHandshakeException("not trusted"), base)
        val noRoute = Api.describe(ConnectException("Connection refused"), base)
        val notVideodyne = Api.describe(SerializationException("Unexpected JSON token"), base)
        val unknownHost = Api.describe(UnknownHostException("No address associated with hostname"), base)
        val other = Api.describe(HttpStatus(500), base)
        val all = listOf(wrongKey, certificate, noRoute, notVideodyne, unknownHost, other)
        assertEquals(all.size, all.toSet().size) // no two failures read the same
        assertTrue(wrongKey, wrongKey.contains("access key"))
        assertTrue(certificate, certificate.contains("certificate"))
        assertTrue(noRoute, noRoute.contains("didn't answer"))
        assertTrue(notVideodyne, notVideodyne.contains("Videodyne's API"))
        assertTrue(unknownHost, unknownHost.contains("couldn't be looked up"))
    }

    @Test fun aNameThatNeverBecameAnAddressNamesTheLookup() {
        // A name that never resolved is not a route or a port: it has no address to reach, so the sentence
        // must name the hostname and the lookup rather than send the reader to check reachability.
        val unknown = Api.describe(UnknownHostException("No address associated with hostname"), "https://dvr.example.com:8420")
        assertTrue(unknown, unknown.contains("The name dvr.example.com couldn't be looked up on this network"))
        assertFalse(unknown, unknown.contains("didn't answer"))
        assertTrue(Api.describe(UnknownHostException("No address")).contains("The name the server couldn't be looked up on this network"))
    }

    @Test fun aWrappedCauseStillNamesIt() {
        // the platform often nests the real reason, so the whole chain is read, not just the outer exception
        val wrapped = IOException("failed", SSLHandshakeException("bad certificate"))
        assertTrue(Api.describe(wrapped).contains("certificate"))
        val noName = IOException("failed", UnknownHostException("No address associated with hostname"))
        assertTrue(Api.describe(noName, "https://dvr.example.com:8420").contains("dvr.example.com couldn't be looked up"))
    }

    @Test
    fun theTrackPressPostsTheLanguageInTheBodyTheRouteReads() {
        // `src/tracks.js` reads `{"track":"..."}` and refuses a blank one with a 400, so a row that carries only
        // a title is a switch that is heard and never posted (`public/player-tracks.js:trackBody`).
        assertEquals("""{"track":"spa"}""", Api.trackJson("spa"))
        assertEquals("""{"track":"eng"}""", Api.trackJson(" eng "))
        assertNull("a row with no language is never posted", Api.trackJson(""))
        assertNull(Api.trackJson("   "))
        assertNull(Api.trackJson(null))

        // the two answers: a series keeps the language, a film says nothing was stored, and DELETE says whether
        // a stored choice was there to forget
        assertEquals("show", json.decodeFromString<TrackAnswer>("""{"track":"spa","saved":"show"}""").saved)
        assertEquals("once", json.decodeFromString<TrackAnswer>("""{"track":"spa","saved":"once"}""").saved)
        assertEquals(true, json.decodeFromString<TrackAnswer>("""{"forgotten":true}""").forgotten)

        val api = Api("192.168.1.110:8420", "s3cr3t")
        assertEquals("/api/channels/7/track", api.trackUrl(7))
        assertTrue("the key still travels as a header", !api.trackUrl(7).contains("s3cr3t"))
    }

    @Test fun theSentenceNamesTheAddress() {
        assertTrue(Api.describe(ConnectException("Connection refused"), "https://dvr.example.com:8420").contains("https://dvr.example.com:8420"))
        assertTrue(Api.describe(ConnectException("Connection refused")).contains("the server"))
    }
}