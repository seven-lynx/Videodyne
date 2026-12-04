package com.videodyne

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The guide is the server's answer about its own clock, so a device clock that is wrong must not
 * move it. No player, no device, no server: the device clock is a lambda the test advances.
 */
class ServerClockTest {

    private var deviceMs = 1_000_000_000_000L
    private val clock = ServerClock { deviceMs }

    @Test fun beforeAServerAnswersItIsTheDeviceClock() {
        assertFalse(clock.isSynced())
        assertEquals(deviceMs / 1000.0, clock.now(), 0.001)
    }

    @Test fun aDeviceClockAnHourSlowStillResolvesTheServersNow() {
        val serverNow = 1_700_000_000.0
        clock.sync(serverNow, deviceMs)
        assertEquals(serverNow, clock.now(), 0.001)
        deviceMs += 5_000 // five seconds later the guide is still on the server's clock
        assertEquals(serverNow + 5.0, clock.now(), 0.001)
    }

    @Test fun aDeviceClockThatJumpsBackIsCorrectedToo() {
        val serverNow = 1_700_000_000.0
        clock.sync(serverNow, deviceMs)
        deviceMs -= 3_600_000 // the viewer sets the clock an hour back
        assertEquals(serverNow - 3_600.0, clock.now(), 0.001)
    }

    @Test fun theNextAnswerResetsTheCorrection() {
        clock.sync(1_700_000_000.0, deviceMs)
        deviceMs += 60_000
        clock.sync(1_700_000_120.0, deviceMs) // the server's own answer, 120 s after the first one
        assertEquals(1_700_000_120.0, clock.now(), 0.001)
    }

    @Test fun anAnswerWithNoClockInItIsNotAReading() {
        clock.sync(1_700_000_000.0, deviceMs)
        val corrected = clock.now()
        clock.sync(0.0, deviceMs) // EpgResponse.now defaults to 0.0
        assertTrue(clock.isSynced())
        assertEquals(corrected, clock.now(), 0.001)
    }
}
