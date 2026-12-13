package com.videodyne

import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes

/**
 * The live picture's own numbers, as a rule with no player and no device in it, so a test can hold them.
 *
 * The server publishes a playlist that only grows (`-hls_list_size 0`, `src/broadcaster.js`) and stops a
 * channel 25 seconds after the last viewer asks for it, so the player is the only thing that can decide how
 * far behind the edge it plays. A picture pinned to 1x never gives back a segment it lost to a slow minute on
 * a home upload: it sits three segments behind the edge, and every hiccup takes the rest. That is the freeze
 * the report describes - "Tuning…" every few minutes on a link that was fine - so the picture may fall no
 * further than six segments behind, and it closes the gap at up to 1.2x rather than by jumping past it.
 */
object LiveRules {
    /** Four-second segments (`SEG_SECONDS`, `src/broadcaster.js`), and a tune-in three of them behind. */
    const val TARGET_OFFSET_MS = 12_000L

    /** Never slower than real time: a live picture that lags on purpose reads as a broken one. */
    const val MIN_SPEED = 1f

    /** Fast enough to take back a missed segment in a minute or two, slow enough not to be heard. */
    const val MAX_SPEED = 1.2f

    /**
     * How often a paused picture asks for the playlist again. The server forgets a viewer after 25 seconds,
     * so this has to be well inside that (`src/broadcaster.js`), and it costs one small request.
     */
    const val HOLD_MS = 10_000L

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
}
