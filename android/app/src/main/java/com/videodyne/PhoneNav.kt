package com.videodyne

/**
 * What Back means on the phone.
 *
 * The TV app answers Back itself on the remote (`AppVm.playerKey`), where it asks twice before the
 * activity closes. The phone has no remote, so Back is the only way out and the order matters:
 * collapse a fullscreen player first, then leave the channel, then step out of a library page, then
 * leave the library or the downloads tab, and only then let Android close the app. A landscape window
 * is the whole screen already, so it has nothing to collapse and Back there leaves the channel first.
 * The rule is a value rather than a lambda inside the composable, so a unit test reaches it with no
 * device and no player.
 */
object PhoneNav {

    enum class Back { NONE, COLLAPSE, STOP, PAGE, TAB }

    /**
     * [page] is the library's page while the Library tab is up, and null while it is not: `PAGE` steps back
     * inside the library, `TAB` steps out of it, so the bottom bar is not the only way out of the tab.
     * [downloads] is the Downloads tab, which keeps no page of its own: one press leaves it (`58-anod/a6`).
     */
    fun back(
        playing: Boolean,
        expanded: Boolean,
        landscape: Boolean,
        page: LibView? = null,
        downloads: Boolean = false,
    ): Back = when {
        expanded && !landscape -> Back.COLLAPSE
        playing -> Back.STOP
        downloads -> Back.TAB
        page == null -> Back.NONE
        page == LibView.RAILS -> Back.TAB
        else -> Back.PAGE
    }
}
