package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A question that failed is not the server's "no".
 *
 * The shipped loop wrote `canSkip = answer?.canSkip == true` (`AppVm.kt:786`), so a timeout, a 401, a
 * redirect or a certificate the phone refuses took the pill off the break the viewer was watching, and
 * said nothing anywhere. This file pins the replacement: the last answer is kept for one interval plus
 * the request's own time, a real answer always wins, and a stale failure never invents a pill.
 */
class AiringStateTest {

    private val breakOn = Airing(kind = "advert", adsOn = true, adBreak = AdBreak(start = 0.0, end = 1_000_000.0, endsIn = 30.0), canSkip = true)
    private val noBreak = Airing(kind = "content", adsOn = true, adBreak = null, canSkip = false)

    @Test fun aFailedQuestionKeepsTheLastAnswer() {
        val state = AiringState().next(breakOn, 1_000L).next(null, 2_000L)
        assertEquals("the answer is still the break", breakOn, state.answer)
        assertTrue("and the failure is on record", state.failed)
        assertEquals("1 s old", 1_000L, state.ageMs(2_000L))
    }

    @Test fun aRealNoStillTakesThePillDown() {
        // a break that ended answers with no break, and that answer is never held back by an earlier failure
        val state = AiringState().next(breakOn, 1_000L).next(null, 2_000L).next(noBreak, 3_000L)
        assertEquals("the server's no replaced the break", noBreak, state.answer)
        assertFalse("and the failure is cleared", state.failed)
    }

    @Test fun thePillSurvivesAFailedPollInsideTheHold() {
        val state = AiringState().next(breakOn, 0L).next(null, AiringPoll.INTERVAL_MS)
        assertEquals("one missed question does not take the pill off", SkipPill.State.ENABLED, state.pill(onChannel = true, covered = false, behindSec = 12.0, nowMs = AiringPoll.INTERVAL_MS))
    }

    @Test fun aFailureThatOutlivesTheHoldShowsNothing() {
        val hold = AiringPoll.INTERVAL_MS + AiringState.REQUEST_MS
        val state = AiringState().next(breakOn, 0L).next(null, hold + 1)
        assertEquals("an answer older than the hold is not the picture", SkipPill.State.HIDDEN, state.pill(onChannel = true, covered = false, behindSec = 0.0, nowMs = hold + 1))
    }

    @Test fun noAnswerAtAllShowsNothing() {
        assertEquals("nothing has been asked", SkipPill.State.HIDDEN, AiringState().pill(onChannel = true, covered = false, behindSec = 0.0, nowMs = 0))
        assertEquals("a failed first question invents no pill", SkipPill.State.HIDDEN, AiringState().next(null, 0).pill(onChannel = true, covered = false, behindSec = 0.0, nowMs = 0))
    }

    @Test fun aFilmOnScreenShowsNoPill() {
        val state = AiringState().next(breakOn, 0L)
        assertEquals("a film's own transport is its control", SkipPill.State.HIDDEN, state.pill(onChannel = false, covered = false, behindSec = 0.0, nowMs = 0))
    }
}
