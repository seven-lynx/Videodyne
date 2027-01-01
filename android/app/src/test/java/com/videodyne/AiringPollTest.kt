package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * When the phone asks the server for the airing verdict. The pill is drawn from `canSkip` alone
 * (`SkipPill.visible`, `phone/ui/PhoneScreens.kt`), and the flag is refreshed on a three-second loop
 * (`AppVm`), which is the cadence a break forty seconds long can carry - but only if the first question
 * is asked at the moment a viewer starts looking. It was not: a tune, a resume after the app was in the
 * background, and a skip that has settled each left the pill off for one whole interval, so a break that
 * began while the viewer was away was drawn as a break with nothing to press.
 *
 * The rule is kept here, free of Android types, so a JVM test can hold it.
 */
class AiringPollTest {

    @Test fun aChannelPlayingIsTheOnlyThingThatAsks() {
        assertTrue("a channel on screen is a verdict worth asking for", AiringPoll.asks(channel = true, film = false, server = true))
        assertFalse("a film's own transport is its control", AiringPoll.asks(channel = true, film = true, server = true))
        assertFalse("nothing is playing here", AiringPoll.asks(channel = false, film = false, server = true))
        assertFalse("no address, nothing to ask", AiringPoll.asks(channel = true, film = false, server = false))
    }

    @Test fun aTuneAsksAtOnce() {
        assertTrue("a tune is the moment the viewer starts watching a break", AiringPoll.due(reason = AiringPoll.Reason.TUNE, pending = false))
    }

    @Test fun aResumeAsksAtOnce() {
        assertTrue("coming back from the background rejoins a break that may have started meanwhile", AiringPoll.due(reason = AiringPoll.Reason.RESUME, pending = false))
    }

    @Test fun aSettledSkipAsksAgain() {
        assertTrue("the break after the one just cut is not the one the loop is holding", AiringPoll.due(reason = AiringPoll.Reason.AFTER_SKIP, pending = false))
    }

    @Test fun aQuestionAlreadyInFlightIsNotAskedTwice() {
        for (why in AiringPoll.Reason.entries) {
            assertFalse("$why while the previous answer is on its way stacks a second request", AiringPoll.due(reason = why, pending = true))
        }
    }

    @Test fun theLoopKeepsItsCadence() {
        assertEquals("the loop's interval is the three seconds the web polls at", 3000L, AiringPoll.INTERVAL_MS)
    }
}
