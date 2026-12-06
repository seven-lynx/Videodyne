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
}
