package com.videodyne

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The rule behind #303, on the JVM: a name is answered by whichever network the device is on, so the client is
 * rebuilt on a move and the next request resolves it again - while the network the app started on, and an
 * address that is a literal, change nothing. `docs/REMOTE.md` section 3 is why the same name has two answers.
 */
class NetWatchTest {

    @Test fun theFirstNoticeIsTheNetworkTheAppStartedOn() {
        // the framework reports the current network the moment a callback is registered, and that is not a move:
        // acting on it would rebuild the client and fetch the guide again on every launch
        assertFalse("the network the app started on is a change", NetWatch().moved())
    }

    @Test fun everyNoticeAfterThatIsAMove() {
        val watch = NetWatch()
        watch.moved() // the one the app started on
        assertTrue("joining a Wi-Fi network is not seen", watch.moved())
        assertTrue("landing on mobile data is not seen", watch.moved())
    }

    @Test fun aNameFollowsTheNetworkAndALiteralDoesNot() {
        // a name is looked up by the network it is asked from, so a new network is worth a new client
        for (named in listOf("studio.lan", "nas", "box.example.com", "studio.lan:8420", "https://studio.lan:8443")) {
            assertTrue("\"$named\" is a name and has to be asked again", Api(named).followsNetwork)
        }
        // an address is the same address on every network, so nothing about it can go stale
        for (literal in listOf("192.168.1.110:8420", "http://192.168.1.110:8420", "[fe80::1]:8420", "")) {
            assertFalse("\"$literal\" is a literal and cannot move", Api(literal).followsNetwork)
        }
    }
}
