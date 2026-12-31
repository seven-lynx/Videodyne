package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * What a name typed with no port is tried at.
 *
 * The server holds two doors, 8420 and its TLS listener on 8443, and `https://name` resolves to 443, which
 * is a door nothing answers on: measured 2026-12-31, `https://videodyne.roamtheweb.app:8443/` answers 200 and
 * `:443` resets the connection. So a bare name walks the doors the server does hold before the scheme's own
 * default, and a typed port is tried alone. Pure, so it runs on the JVM with no socket.
 */
class AddressTest {
    @Test fun aBarePublicNameTriesTheTlsDoorThenThePlainOne() {
        assertEquals(
            listOf(
                "https://videodyne.roamtheweb.app:8443",
                "http://videodyne.roamtheweb.app:8420",
                "https://videodyne.roamtheweb.app",
            ),
            Api.candidates("videodyne.roamtheweb.app"),
        )
    }

    @Test fun aTypedPortIsTriedAlone() {
        // the owner has said which door it is; a second connection to another port would be a guess
        assertEquals(listOf("https://dvr.example.com:8443"), Api.candidates("dvr.example.com:8443"))
        assertEquals(listOf("http://192.168.1.110:8420"), Api.candidates("192.168.1.110:8420"))
    }

    @Test fun aTypedSchemeOnABareNameKeepsItsDoorFirst() {
        assertEquals(listOf("https://dvr.example.com:8443", "http://dvr.example.com:8420", "https://dvr.example.com"), Api.candidates("https://dvr.example.com"))
        assertEquals(listOf("http://192.168.1.110:8420", "https://192.168.1.110:8443"), Api.candidates("http://192.168.1.110"))
    }

    @Test fun aBareNameOnTheOwnersNetworkUsesPlainFirst() {
        assertEquals(listOf("http://nas:8420", "https://nas:8443"), Api.candidates("nas"))
    }

    @Test fun aBareNameWithAPathOrAUserStillCarriesThePath() {        assertEquals(
            listOf("https://box.example.com:8443/videodyne", "http://box.example.com:8420/videodyne", "https://box.example.com/videodyne"),
            Api.candidates("box.example.com/videodyne"),
        )
        // a pasted user is not used, but it must not be read as the host: `parse` keeps it in the base, and the
        // two doors are built on the authority as typed
        assertEquals(
            listOf("https://someone@box.example.com:8443", "http://someone@box.example.com:8420", "https://someone@box.example.com"),
            Api.candidates("someone@box.example.com"),
        )
    }

    @Test fun anIPv6LiteralWithNoPortIsTriedAtBothDoors() {
        assertEquals(
            listOf("https://[2606:4700::1]:8443", "http://[2606:4700::1]:8420", "https://[2606:4700::1]"),
            Api.candidates("[2606:4700::1]"),
        )
        assertEquals(listOf("https://[2606:4700::1]:8443"), Api.candidates("[2606:4700::1]:8443"))
    }

    @Test fun theBaseStaysTheFirstDoor() {
        // what the screen shows and what a refusal names is the address the owner typed, resolved once
        assertEquals("https://videodyne.roamtheweb.app", Api.normalise("videodyne.roamtheweb.app"))
        assertEquals("https://videodyne.roamtheweb.app:8443", Api.parse("videodyne.roamtheweb.app").tries.first())
    }
}
