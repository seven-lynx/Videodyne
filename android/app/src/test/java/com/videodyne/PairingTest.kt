package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PairingTest {

    @Test fun theAlphabetIsTheServers() {
        // src/auth.js PIN_ALPHABET: 30 glyphs, and none of the six a person reads twice
        assertEquals(30, Pairing.ALPHABET.length)
        for (glyph in "01IOLU") assertFalse("$glyph is in the alphabet", Pairing.ALPHABET.contains(glyph))
    }

    @Test fun whatAPersonWritesIsReadPast() {
        // the panel shows "K7M3-QR9X": lower case, the dash and a stray space are all how it gets typed
        assertEquals("K7M3QR9X", Pairing.normalise(" k7m3-qr9x "))
        assertEquals("K7M3QR9X", Pairing.normalise("K7M3 QR9X"))
    }

    @Test fun aGlyphTheAlphabetDoesNotHaveIsNamed() {
        // 0, 1, I, O, L and U are deliberately absent, so one typed is a typo worth a sentence
        for (glyph in "01IOLU") {
            val said = Pairing.problem("AAAA${glyph}AA")
            assertTrue("$glyph was accepted", said != null && said.contains("\"$glyph\""))
        }
    }

    @Test fun eightGoodCharactersAreReady() {
        assertNull(Pairing.problem("K7M3-QR9X"))
        assertTrue(Pairing.complete("k7m3qr9x"))
        assertFalse(Pairing.complete("K7M3"))
        assertFalse(Pairing.complete("K7M3QR9O"))
    }

    @Test fun emptinessAndLengthSayWhichTheyAre() {
        assertTrue(Pairing.problem("")!!.contains("Type the PIN"))
        assertTrue(Pairing.problem("K7M3")!!.contains("8 characters"))
    }

    @Test fun aRefusalIsWhatTheScreenSays() {
        // the error is the whole message: a refused connection must never be papered over with a happy sentence
        assertEquals("That PIN has expired.", Pairing.notice("That PIN has expired.", "192.168.8.227:8420"))
        assertEquals("That PIN has expired.", Pairing.notice("That PIN has expired.", null))
    }

    @Test fun aConnectionThatWorkedNamesTheServer() {
        assertEquals("Connected to 192.168.8.227:8420", Pairing.notice(null, "192.168.8.227:8420"))
        assertEquals("Connected to videodyne.roamtheweb.app:8443",
            Pairing.notice(null, "videodyne.roamtheweb.app:8443"))
    }

    @Test fun aDeviceThatHasNotConnectedConfirmsNothing() {
        // no successful connection, no server to announce: a saved address alone is not a connection
        assertNull(Pairing.notice(null, null))
        assertNull(Pairing.notice(null, ""))
        assertNull(Pairing.notice(null, "   "))
    }
}
