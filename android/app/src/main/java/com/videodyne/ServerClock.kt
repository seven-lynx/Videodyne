package com.videodyne

/**
 * What time it is *on the server*, so a box with a wrong clock still shows the right programme.
 *
 * The guide is the server's answer about its own clock: `GET /api/epg` returns `now` beside the
 * programmes. This app used to take that value and then overwrite it with the device clock on the
 * next tick, so a stick whose clock is an hour out - no RTC, NTP not yet synced, a viewer who set
 * the time by hand - highlighted the wrong programme as NOW, landed the guide on the wrong column
 * and got the wrong answer from [GuideNav.tunable]. The server was right the whole time.
 *
 * So the offset is the rule: one reading of the server's clock measures how far out the device is,
 * and every later reading is the device's own advance added to that. It lives here with no player,
 * no device and no server in it, so a test can hold it - the shape [Retry] and [GuideNav] use.
 */
class ServerClock(private val deviceMillis: () -> Long = { System.currentTimeMillis() }) {

    /** Seconds the device clock is out by, or `null` until a server has answered once. */
    private var offsetSec: Double? = null

    /**
     * The server says it is `serverNow`. Record what that makes the device clock wrong by.
     *
     * An answer with no clock in it (`EpgResponse.now` defaults to `0.0`, a proxy that dropped the
     * field) is not a reading and must not zero a correction that is already working.
     */
    fun sync(serverNow: Double, atDeviceMillis: Long = deviceMillis()) {
        if (serverNow > 0) offsetSec = serverNow - atDeviceMillis / 1000.0
    }

    /** Now, as the server would put it: the device's own advance on top of the last correction. */
    fun now(): Double = deviceMillis() / 1000.0 + (offsetSec ?: 0.0)

    /** True once a server has answered, so a caller can tell a guess from a correction. */
    fun isSynced(): Boolean = offsetSec != null
}
