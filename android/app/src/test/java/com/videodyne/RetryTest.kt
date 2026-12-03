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
}
