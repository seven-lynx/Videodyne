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
 */
class SkipPillTest {

    @Test fun aBreakOnAChannelPutsThePillUpWithNoBannerInvolved() {
        assertTrue("a break on air on the channel being watched draws the pill", SkipPill.visible(canSkip = true, onChannel = true, covered = false))
    }

    @Test fun theServersVerdictIsTheOnlyThingThatPutsItUp() {
        assertFalse("no verdict from the server, no pill - a clock of this box may not cut a programme", SkipPill.visible(canSkip = false, onChannel = true, covered = false))
        assertFalse("a film is not a channel: its own transport is the control", SkipPill.visible(canSkip = true, onChannel = false, covered = false))
        assertFalse("nothing tuned, nothing to skip", SkipPill.visible(canSkip = false, onChannel = false, covered = false))
    }

    @Test fun aScreenOverThePictureTakesItAway() {
        assertFalse("the guide is the whole screen: the pill would sit on a grid", SkipPill.visible(canSkip = true, onChannel = true, covered = true))
    }

    @Test fun theHintNamesTheOneKeyThatPressesIt() {
        // Nothing under the picture holds Compose focus, so the only press is the held OK that
        // `AppVm.playerKey` answers with `skipAds()`. A bare OK would read as the short press, which
        // opens the guide.
        assertEquals("a pill with no focus says hold OK", "hold OK", SkipPill.hint(focusable = false))
        assertEquals("a pill the D-pad can reach is pressed with OK", "OK", SkipPill.hint(focusable = true))
    }
}
