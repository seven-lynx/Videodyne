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

    /**
     * Whether a 404 on [url] means "go back to live" rather than "this channel is gone".
     *
     * A playlist that 404s is a channel that was removed or switched off (`src/server.js` answers that only for
     * a row it cannot find, or one that is disabled) and no amount of asking changes it. A *segment* that 404s
     * is the other thing entirely: the rolling window behind the edge moved on while this picture was paused,
     * rewound or drifting, and the channel is still on air with its window waiting a few seconds forward. The
     * server names its segments `r<n>_<nnnnn>.ts` (`src/broadcaster.js`), so the extension is what tells the two
     * apart - and before this rule a paused picture that outlasted the window ended the channel instead.
     */
    fun behindLive(url: String?, httpStatus: Int?): Boolean =
        httpStatus == 404 && url?.substringBefore('?')?.endsWith(".ts") == true
}
