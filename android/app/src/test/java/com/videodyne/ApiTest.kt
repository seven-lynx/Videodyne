package com.videodyne

import java.io.IOException
import java.net.ConnectException
import javax.net.ssl.SSLHandshakeException
import kotlinx.serialization.SerializationException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiTest {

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
        for (url in listOf(api.liveUrl(7, "viewer1"), api.artUrl(42))) {
            assertTrue(url, !url.contains("s3cr3t"))
            assertTrue(url, !url.contains("key="))
        }
    }

    @Test fun aServerWithNoPasswordSendsNoHeader() {
        assertEquals(emptyMap<String, String>(), Api("192.168.1.110:8420").headers)
    }

    // ---- the sentence a failure shows -------------------------------------------

    @Test fun everyFailureReadsDifferently() {
        val base = "https://dvr.example.com:8420"
        val wrongKey = Api.describe(HttpStatus(401), base)
        val certificate = Api.describe(SSLHandshakeException("not trusted"), base)
        val noRoute = Api.describe(ConnectException("Connection refused"), base)
        val notVideodyne = Api.describe(SerializationException("Unexpected JSON token"), base)
        val other = Api.describe(HttpStatus(500), base)
        val all = listOf(wrongKey, certificate, noRoute, notVideodyne, other)
        assertEquals(all.size, all.toSet().size) // no two failures read the same
        assertTrue(wrongKey, wrongKey.contains("access key"))
        assertTrue(certificate, certificate.contains("certificate"))
        assertTrue(noRoute, noRoute.contains("didn't answer"))
        assertTrue(notVideodyne, notVideodyne.contains("Videodyne's API"))
    }

    @Test fun aWrappedCauseStillNamesIt() {
        // the platform often nests the real reason, so the whole chain is read, not just the outer exception
        val wrapped = IOException("failed", SSLHandshakeException("bad certificate"))
        assertTrue(Api.describe(wrapped).contains("certificate"))
    }

    @Test fun theSentenceNamesTheAddress() {
        assertTrue(Api.describe(ConnectException("Connection refused"), "https://dvr.example.com:8420").contains("https://dvr.example.com:8420"))
        assertTrue(Api.describe(ConnectException("Connection refused")).contains("the server"))
    }
}