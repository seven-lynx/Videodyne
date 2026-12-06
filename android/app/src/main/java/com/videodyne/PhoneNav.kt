package com.videodyne

/**
 * What Back means on the phone.
 *
 * The TV app answers Back itself on the remote (`AppVm.playerKey`), where it asks twice before the
 * activity closes. The phone has no remote, so Back is the only way out and the order matters:
 * collapse a fullscreen player first, then leave the channel, and only then let Android close the
 * app. A landscape window is the whole screen already, so it has nothing to collapse and Back there
 * leaves the channel first. The rule is a value rather than a lambda inside the composable, so a unit
 * test reaches it with no device and no player.
 */
object PhoneNav {

    enum class Back { NONE, COLLAPSE, STOP }

    fun back(playing: Boolean, expanded: Boolean, landscape: Boolean): Back = when {
        expanded && !landscape -> Back.COLLAPSE
        playing -> Back.STOP
        else -> Back.NONE
    }
}
