package com.videodyne

/**
 * What the last airing answer was, and how old it is.
 *
 * `pollAiring` used to write `canSkip = answer?.canSkip == true` (`AppVm.kt:786`), so one failed question -
 * a timeout on a 20 s read, a 401, a redirect, a certificate the phone refuses - read as "no break" and
 * took the pill off a break that was still playing. A question is not the verdict: a failure keeps the
 * last answer for up to one interval plus the request's own time, and only the server's "no" clears it.
 *
 * Kept off Android types so the rule is a JVM test, the way `SkipPill` and `PhoneInset` are.
 */
data class AiringState(
    /** The last answer the server gave, or null when none has arrived for this channel. */
    val answer: Airing? = null,
    /** When that answer arrived, in `SystemClock.uptimeMillis`-style milliseconds. */
    val atMs: Long = 0,
    /** Whether a question failed since it arrived: the pill stays up, and a note was logged. */
    val failed: Boolean = false,
) {
    /**
     * This state after the next answer. `answer` null is a failed question: the last answer stands, the
     * age keeps counting, and the caller logs it.
     */
    fun next(answer: Airing?, nowMs: Long): AiringState =
        if (answer != null) AiringState(answer, nowMs, failed = false)
        else if (this.answer == null) this
        else copy(failed = true)

    /** How long ago the answer arrived, or 0 before the first one. */
    fun ageMs(nowMs: Long): Long = if (answer == null) 0 else (nowMs - atMs).coerceAtLeast(0)

    /**
     * The pill's state on the channel being watched. A failed question inside the hold keeps what the last
     * good answer said - `failed` never lowers a verdict, it only stops a missing one from clearing it.
     */
    fun pill(
        onChannel: Boolean,
        covered: Boolean,
        behindSec: Double,
        nowMs: Long,
        holdMs: Long = AiringPoll.INTERVAL_MS + REQUEST_MS,
    ): SkipPill.State {
        val a = answer ?: return SkipPill.State.HIDDEN
        val age = ageMs(nowMs)
        if (failed && age > holdMs) return SkipPill.State.HIDDEN // nothing true is known any more
        return SkipPill.state(
            canSkip = a.canSkip,
            onChannel = onChannel,
            covered = covered,
            breakEndMs = a.adBreak?.end?.times(1000)?.toLong(),
            elapsedMs = age,
            behindSec = behindSec,
        )
    }

    companion object {
        /** `Api.fetch`'s read timeout: the longest a question can be in flight before it fails. */
        const val REQUEST_MS = 20_000L
    }
}
