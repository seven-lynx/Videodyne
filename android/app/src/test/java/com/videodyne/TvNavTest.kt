package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Test

class TvNavTest {

    @Test fun backFromThePictureStopsTheChannel() {
        assertEquals(TvNav.Back.STOP, TvNav.back(playing = true))
    }

    @Test fun withNothingPlayingBackIsTheExitPrompt() {
        assertEquals(TvNav.Back.EXIT_PROMPT, TvNav.back(playing = false))
    }

    // ---- and what Back means once the guide is up ---------------------------------

    @Test fun backOverAPlayingChannelGoesToTheChipsFromARow() {
        assertEquals(TvNav.GuideBack.CHIPS, TvNav.guideBack(playing = true, onChips = false))
        assertEquals(TvNav.GuideBack.CHIPS, TvNav.guideBack(playing = false, onChips = false))
    }

    @Test fun backFromTheChipsStepsOutOfTheGuide() {
        // a Fire TV remote has no Guide key, so the picture has to be one press past the chips
        assertEquals(TvNav.GuideBack.PICTURE, TvNav.guideBack(playing = true, onChips = true))
    }

    @Test fun backFromTheChipsWithNothingPlayingIsStillTheWayOut() {
        assertEquals(TvNav.GuideBack.EXIT, TvNav.guideBack(playing = false, onChips = true))
    }
}
