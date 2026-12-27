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
}
