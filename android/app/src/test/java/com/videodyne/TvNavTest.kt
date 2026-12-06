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
}
