package com.videodyne

/**
 * Whether a failed tune-in is worth another attempt, as a rule with no player, no device and no server in
 * it, so a test can hold it.
 *
 * A live channel fails for two different kinds of reason and they want opposite answers. The server may
 * still be spinning the encoder up, or the link may have dropped for a moment: that passes on its own, and
 * the player waits a little longer and tries again, for as long as the channel stays selected. Or the
 * request itself may be wrong - the access key was withdrawn, the channel is gone, the address now answers
 * something that is not Videodyne - and asking again cannot change that answer. It only hides the sentence
 * that says which it was, and every rejected key is counted by the server, which is a wall on the next
 * login attempt (`src/auth.js`).
 */
object Retry {
    /**
     * `httpStatus` is what the server answered, or `null` when the failure happened before any answer - no
     * route, a certificate this phone will not trust, a segment that timed out. Only a 4xx is final: a 5xx
     * is the server having a bad moment, and the channel it is encoding may still come up.
     */
    fun worthRetrying(httpStatus: Int?): Boolean = httpStatus == null || httpStatus !in 400..499
}
