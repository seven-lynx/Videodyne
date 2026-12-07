package com.videodyne

/**
 * What Back means on the TV while the picture is on screen.
 *
 * The phone answers Back itself (`PhoneNav`), where fullscreen collapses first. The TV has one
 * level, so Back leaves the channel: the stream stops, the server's encoder is freed, and the
 * guide comes back. A Fire TV remote has no stop key, so Back is the only control every remote
 * carries; where a remote does have one (`KEYCODE_MEDIA_STOP`) it lands in the same place.
 *
 * With nothing playing there is nothing to leave, and Back becomes the app's exit prompt - it asks
 * twice before the activity closes (`AppVm.exitPrompt`).
 */
object TvNav {

    enum class Back { STOP, EXIT_PROMPT }

    fun back(playing: Boolean): Back = if (playing) Back.STOP else Back.EXIT_PROMPT

    /** What Back means while the guide is up: over the picture, over a row, or over the chips. */
    enum class GuideBack { PICTURE, CHIPS, EXIT }

    /**
     * Back in the guide, from either zone.
     *
     * A row sends the focus up to the filter chips, whatever is playing: the chips are the top of the guide,
     * and climbing to them one row at a time is the long way round. The chips are the top, so Back there steps
     * out of the guide - back to the picture when a channel is playing (a Fire TV remote has no Guide key, and
     * the row that is playing may be scrolled out of sight), or the exit prompt when nothing is.
     */
    fun guideBack(playing: Boolean, onChips: Boolean): GuideBack = when {
        !onChips -> GuideBack.CHIPS
        playing -> GuideBack.PICTURE
        else -> GuideBack.EXIT
    }
}
