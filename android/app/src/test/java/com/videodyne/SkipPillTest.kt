package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Skip Ads pill is a control a viewer looks for while a break plays, and the TV drew it inside the
 * info banner - which `Osd()` closes five seconds after a key. `canSkip` is the server's own verdict
 * (`src/skip.js`: a break airing, both advert switches on, two seconds left) and the web paints its
 * button from that and nothing else, so the pill must outlive the banner. Nothing here takes a banner
 * window as an argument, because a pill that can be closed by one is the defect this file pins.
 *
 * The last class pins what the picture's lag does: the verdict closes two seconds before the break ends
 * on the schedule, the viewer is behind it, and the pill has to stay on the advert that is still playing
 * rather than vanish under it.
 */
class SkipPillTest {

    private fun state(
        canSkip: Boolean = false,
        onChannel: Boolean = true,
        covered: Boolean = false,
        breakEndMs: Long? = null,
        elapsedMs: Long = 0,
        behindSec: Double = 12.0,
    ) = SkipPill.state(canSkip, onChannel, covered, breakEndMs, elapsedMs, behindSec)

    @Test fun aBreakOnAChannelPutsThePillUpWithNoBannerInvolved() {
        assertEquals("a break on air on the channel being watched draws the pill", SkipPill.State.ENABLED, state(canSkip = true))
        assertTrue("and it is on the picture", SkipPill.visible(SkipPill.State.ENABLED))
    }

    @Test fun theServersVerdictIsTheOnlyThingThatPutsItUp() {
        assertEquals("no verdict, no named break: nothing to draw", SkipPill.State.HIDDEN, state())
        assertEquals("a film is not a channel", SkipPill.State.HIDDEN, state(canSkip = true, onChannel = false))
    }

    @Test fun aScreenOverThePictureTakesItAway() {
        assertEquals("the guide is the whole screen", SkipPill.State.HIDDEN, state(canSkip = true, covered = true))
        assertEquals("even the dimmed pill is gone under a screen", SkipPill.State.HIDDEN, state(breakEndMs = 100_000L, elapsedMs = 95_000L, covered = true))
    }

    @Test fun theVerdictClosedButThePictureStillInsideTheBreakIsDimmed() {
        // the break ends at 100 s of the schedule and the picture is 12 s behind it, so the viewer's own
        // edge reaches the end when the answer is 12 s old - and 5 s in, an advert still fills the screen
        assertEquals("still an advert on screen: the pill stays, dimmed", SkipPill.State.ENDING, state(breakEndMs = 100_000L, elapsedMs = 5_000L, behindSec = 12.0))
        assertTrue("dimmed is still drawn", SkipPill.visible(SkipPill.State.ENDING))
    }

    @Test fun thePicturePastTheBreakHidesIt() {
        // the edge passed the break's end 3 s ago: the picture is the programme now
        assertEquals("the programme is on: no pill", SkipPill.State.HIDDEN, state(breakEndMs = 100_000L, elapsedMs = 15_000L, behindSec = 12.0))
    }

    @Test fun aPromoOrAnIdentIsNotABreak() {
        // the answer named no break at all: a promo and an ident follow, and neither is skippable
        assertEquals("no break named, nothing to draw", SkipPill.State.HIDDEN, state(breakEndMs = null, elapsedMs = 0))
    }

    @Test fun theTailIsBoundedSoAStaleAnswerCannotHang() {
        // a lag far past the bound is not believed: the picture cannot be a minute inside a break
        assertEquals("a 90 s lag is not a tail", SkipPill.State.HIDDEN, state(breakEndMs = 1_000_000L, elapsedMs = 1_000L, behindSec = 90.0))
        // an answer held longer than the bound is stale whatever the lag says
        assertEquals("a 30 s old answer is not the picture", SkipPill.State.HIDDEN, state(breakEndMs = 1_000_000L, elapsedMs = 30_000L, behindSec = 20.0))
        // exactly at the bound is the last moment it may show on
        assertEquals("inside the bound it shows", SkipPill.State.ENDING, state(breakEndMs = 100_000L, elapsedMs = 15_000L, behindSec = 30.0))
    }

    @Test fun theEndingPillSaysWhyAPressDoesNothing() {
        assertEquals("Skip ads", SkipPill.label(SkipPill.State.ENABLED))
        assertEquals("the state says so in the pill itself", "Ad break ending", SkipPill.label(SkipPill.State.ENDING))
        assertEquals("and a press names the server's own refusal", "This break is already ending", SkipPill.ENDING_PRESS)
    }

    @Test fun thePillIsAFingerTallEnoughToPress() {
        assertEquals("48 dp is the smallest target a finger is given", 48, SkipPill.HEIGHT_DP)
    }

    @Test fun theHintNamesTheOneKeyThatPressesIt() {
        // Nothing under the picture holds Compose focus, so the only press is the held OK that
        // `AppVm.playerKey` answers with `skipAds()`. A bare OK would read as the short press, which
        // opens the guide.
        assertEquals("a pill with no focus says hold OK", "hold OK", SkipPill.hint(focusable = false))
        assertEquals("a pill the D-pad can reach is pressed with OK", "OK", SkipPill.hint(focusable = true))
    }
}
