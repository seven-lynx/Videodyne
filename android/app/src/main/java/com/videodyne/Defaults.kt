package com.videodyne

/**
 * What a build already holds, and when it is allowed to speak (`90-beta/b1`).
 *
 * A preset is a courtesy to a tester, never an override: an address someone typed wins, and an address
 * someone cleared stays cleared, because a forgotten server that came back on the next launch was never
 * forgotten. That is why the second argument is "was this name ever written" rather than another look at the
 * string: `SharedPreferences` reads a name never set and a name set to `""` the same way, and only
 * `contains` tells them apart (`Prefs.kt:10-16`).
 */
object Defaults {
    fun kept(stored: String, setAtAll: Boolean, preset: String): String =
        when {
            setAtAll -> stored
            else -> preset
        }
}
