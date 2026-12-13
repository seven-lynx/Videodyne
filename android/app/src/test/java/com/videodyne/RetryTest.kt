package com.videodyne

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RetryTest {

    @Test fun aRefusalIsNotWorthRepeating() {
        // 401 is a withdrawn key, 404 a channel that is gone, 429 the server's own throttle: none of them
        // answers differently the second time, so the player stops and shows the sentence instead
        for (code in listOf(400, 401, 403, 404, 410, 429, 451)) assertFalse("HTTP $code", Retry.worthRetrying(code))
    }

    @Test fun aServerHiccupIsWorthAnotherTry() {
        // the channel is still being started, or the box is having a bad minute: a live stream may come up
        for (code in listOf(null, 500, 502, 503, 504)) assertTrue("HTTP $code", Retry.worthRetrying(code))
    }

    @Test fun aMissingSegmentMeansGoBackToLiveNotTheEnd() {
        // the rolling window moved on while the picture was paused or drifting, and the channel is still on air
        assertTrue(Retry.behindLive("https://h/live/4/r7_00021.ts", 404))
        assertTrue("a key on the segment line does not hide the extension", Retry.behindLive("http://h:8420/live/4/r7_00021.ts?key=abc", 404))
    }

    @Test fun aMissingPlaylistOrARefusalIsStillFinal() {
        assertFalse("a channel that is gone stays gone", Retry.behindLive("https://h/live/4/index.m3u8?v=abc", 404))
        assertFalse("a withdrawn key is not a missed window", Retry.behindLive("https://h/live/4/r7_00021.ts", 401))
        assertFalse(Retry.behindLive(null, 404))
        assertFalse("a 5xx is retried, not seeked past", Retry.behindLive("https://h/live/4/r7_00021.ts", 500))
    }
}
