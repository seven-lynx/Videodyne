package com.videodyne

/**
 * Whether this start asks for a server address.
 *
 * The ask belongs to the very first start of an install: `Prefs.firstRunSeen` is written then, so a
 * viewer who skips it lands on the guide and opens Settings from the toolbar or the tab bar when they
 * want a server. A saved address is never asked for, flag or no flag. A pure rule, so the JVM test can
 * prove both starts without an Activity.
 */
object FirstRun {
    fun asks(server: String, seen: Boolean): Boolean = server.isBlank() && !seen

    /** What a launch draws: the guide, and the row its cursor stands on. */
    class Start(val guide: Boolean, val row: Int)

    /**
     * The first frame of a start: the guide, with the last channel's row under the cursor when the box
     * has one, and `-1` when it never tuned anything.
     *
     * A television that tunes on its own starts an encoder and draws a picture before anyone asked to
     * watch anything. The beta README says the app boots on the guide, and the 2026-12-30 Fire TV run
     * found channel 501 playing before the guide was ever drawn - so a launch opens the guide, and the
     * last channel is where the cursor stands rather than what plays. OK is the press that tunes it.
     * A resume is the other case: coming back from the background rejoins the channel the viewer left
     * playing, because they left it playing.
     */
    fun start(lastChannel: Int): Start = Start(guide = true, row = lastChannel)
}
