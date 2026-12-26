package com.videodyne

import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLivePlaybackSpeedControl
import androidx.media3.exoplayer.LivePlaybackSpeedControl

/**
 * The live picture's own numbers, as a rule with no player and no device in it, so a test can hold them.
 *
 * The server publishes a playlist that only grows (`-hls_list_size 0`, `src/broadcaster.js`) and stops a
 * channel 25 seconds after the last viewer asks for it, so the player is the only thing that can decide how
 * far behind the edge it plays. A picture pinned to 1x never gives back a segment it lost to a slow minute on
 * a home upload: it sits three segments behind the edge, and every hiccup takes the rest. That is the freeze
 * the report describes - "Tuning…" every few minutes on a link that was fine - so the picture may fall no
 * further than six segments behind, and it closes the gap at up to 1.2x rather than by jumping past it.
 *
 * That band is for drift nobody asked for. A picture the viewer placed behind the edge - a rewind, or a
 * pause - is held at 1x until the viewer returns it to live (#305): the target stays the edge, and the
 * speed window that would quietly take the picture back is closed.
 */
object LiveRules {
    /** Four-second segments (`SEG_SECONDS`, `src/broadcaster.js`), and a tune-in three of them behind. */
    const val TARGET_OFFSET_MS = 12_000L

    /** Never slower than real time: a live picture that lags on purpose reads as a broken one. */
    const val MIN_SPEED = 1f

    /** Fast enough to take back a missed segment in a minute or two, slow enough not to be heard. */
    const val MAX_SPEED = 1.2f

    /** The live configuration every channel is opened with. */
    fun liveConfig(): MediaItem.LiveConfiguration = MediaItem.LiveConfiguration.Builder()
        .setTargetOffsetMs(TARGET_OFFSET_MS)
        .setMinPlaybackSpeed(MIN_SPEED)
        .setMaxPlaybackSpeed(MAX_SPEED)
        .build()

    /** A channel's media item: HLS, live, and the configuration above. */
    fun liveItem(uri: String): MediaItem = MediaItem.Builder()
        .setUri(uri)
        .setMimeType(MimeTypes.APPLICATION_M3U8)
        .setLiveConfiguration(liveConfig())
        .build()

    /**
     * The speed the live picture may play at, given whether the viewer placed it behind the edge.
     *
     * A picture that fell behind on its own may close the gap at up to [MAX_SPEED]. A picture the viewer
     * rewound or paused stays at [MIN_SPEED] until they return it to live, so the seek is honoured
     * instead of being walked back at 1.2x.
     */
    fun speed(held: Boolean, wanted: Float): Float =
        if (held) MIN_SPEED else wanted.coerceIn(MIN_SPEED, MAX_SPEED)

    /**
     * The cushion a skipped break waits for: the window must carry this much program past the cut.
     */
    const val HOP_CUSHION_MS = 12_000L

    /**
     * The rates a film steps through, the same five the web transport offers (`public/ondemand.js:SPEEDS`).
     * A live channel never uses them: its rate belongs to the catch-up band above, which exists to close drift
     * nobody asked for, not to let a viewer run the broadcast fast.
     */
    val SPEEDS = listOf(0.5f, 1f, 1.25f, 1.5f, 2f)

    /** The next rate in [dir] (+1 faster, -1 slower), clamped at the ends rather than wrapping 2x to 0.5x. */
    fun speedStep(current: Float, dir: Int, live: Boolean = false): Float {
        if (live) return current
        return SPEEDS[(nearest(current) + if (dir < 0) -1 else 1).coerceIn(0, SPEEDS.lastIndex)]
    }

    /**
     * One press of the phone's speed chip: the next rate, and past 2x the bottom of the five.
     *
     * A thumb has one direction where a remote has two keys, so a chip that only climbed would sit at 2x with
     * no way back to 1x short of leaving the film. The rate a live channel plays at is the catch-up band's, so
     * a live channel is untouched here exactly as it is in [speedStep].
     */
    fun speedCycle(current: Float, live: Boolean = false): Float {
        if (live) return current
        return SPEEDS[(nearest(current) + 1) % SPEEDS.size]
    }

    /** Where a step starts: the rate in [SPEEDS] nearest the one in force, a set the five do not hold snapped on. */
    private fun nearest(current: Float): Int {
        var at = SPEEDS.indexOf(1f)
        SPEEDS.forEachIndexed { i, s -> if (kotlin.math.abs(s - current) < kotlin.math.abs(SPEEDS[at] - current)) at = i }
        return at
    }

    /** What the transport says the rate is: `1x`, `1.25x`, `0.5x`. */
    fun speedLabel(rate: Float): String {
        val s = if (rate == rate.toInt().toFloat()) rate.toInt().toString() else rate.toString()
        return s + "x"
    }

    /**
     * Whether a skipped break may be hopped now. `edgeMs` is the playlist window's end, and `cutMs` is the
     * edge read at the press - the end of the last segment the killed run finished, which is where the next
     * run's PTS starts. Hopping at the cut itself would park the picture with no buffer in front of an
     * encoder that has gone back to 1x, so the hop waits a cushion; `0` means no press is armed.
     */
    fun hopReady(edgeMs: Long, cutMs: Long): Boolean =
        cutMs > 0 && edgeMs > cutMs && edgeMs - cutMs >= HOP_CUSHION_MS

}

/**
 * The player's live playback speed, with the one flag the viewer owns (#305).
 *
 * `DefaultLivePlaybackSpeedControl` is a proportional controller: a picture behind its target plays at up
 * to 1.2x until it is back at the target. That is right for drift nobody asked for, and it is what quietly
 * takes a rewind back. [held] is true while the viewer has placed the picture behind the edge - a rewind
 * or a pause - and [LiveRules.speed] keeps such a picture at 1x until the viewer returns it to live.
 *
 * This sits in the player through `ExoPlayer.Builder.setLivePlaybackSpeedControl` rather than a changed
 * `LiveConfiguration`: Media3 1.4.1 refuses to update a media item whose live configuration moved
 * (`HlsMediaSource.canUpdateMediaItem`), so replacing the item would re-prepare and rebuffer the picture.
 */
@OptIn(UnstableApi::class)
class LiveSpeed : LivePlaybackSpeedControl {
    private val inner = DefaultLivePlaybackSpeedControl.Builder().build()

    /** True while the viewer holds the picture behind the live edge: the 1.2x catch-up band is closed. */
    @Volatile
    var held: Boolean = false

    override fun setLiveConfiguration(liveConfiguration: MediaItem.LiveConfiguration) {
        inner.setLiveConfiguration(liveConfiguration)
    }

    override fun setTargetLiveOffsetOverrideUs(liveOffsetUs: Long) {
        inner.setTargetLiveOffsetOverrideUs(liveOffsetUs)
    }

    override fun notifyRebuffer() {
        inner.notifyRebuffer()
    }

    override fun getAdjustedPlaybackSpeed(liveOffsetUs: Long, bufferedDurationUs: Long): Float =
        LiveRules.speed(held, inner.getAdjustedPlaybackSpeed(liveOffsetUs, bufferedDurationUs))

    override fun getTargetLiveOffsetUs(): Long = inner.getTargetLiveOffsetUs()
}
