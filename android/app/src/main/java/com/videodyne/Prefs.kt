package com.videodyne

import android.content.Context
import androidx.core.content.edit
import java.util.UUID

class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("wbtv", Context.MODE_PRIVATE)

    var server: String
        get() = Defaults.kept(
            sp.getString("server", "").orEmpty(),
            sp.contains("server"),
            BuildConfig.VIDEODYNE_SERVER,
        )
        set(v) = sp.edit { putString("server", v) }

    var key: String
        get() = Defaults.kept(
            sp.getString("key", "").orEmpty(),
            sp.contains("key"),
            BuildConfig.VIDEODYNE_KEY,
        )
        set(v) = sp.edit { putString("key", v) }

    var theme: String
        get() = sp.getString("theme", "classic") ?: "classic"
        set(v) = sp.edit { putString("theme", v) }

    /**
     * Whether this install has already been asked for a server address. Written on the first start, so
     * the prompt is shown once and a viewer who skipped it is never asked again; opening Settings by
     * hand is the way back (AppVm.firstRun is the screen's own state, not this flag).
     */
    var firstRunSeen: Boolean
        get() = sp.getBoolean("firstRunSeen", false)
        set(v) = sp.edit { putBoolean("firstRunSeen", v) }

    var autoFullscreen: Boolean
        get() = sp.getBoolean("autoFullscreen", true)
        set(v) = sp.edit { putBoolean("autoFullscreen", v) }

    var filter: String
        get() = sp.getString("filter", "all") ?: "all"
        set(v) = sp.edit { putString("filter", v) }

    var lastChannel: Int
        get() = sp.getInt("lastChannel", -1)
        set(v) = sp.edit { putInt("lastChannel", v) }

    /**
     * This install's viewer id, which is what a resume point is filed under: `/live/:id/index.m3u8?v=` uses
     * it for the pause window and `POST /api/ondemand/progress` for a place in a file. Minted on the first
     * read and kept, because a place belongs to the same viewer across sessions - a new id every launch would
     * be a library that forgets where the viewer was.
     */
    var viewer: String
        get() {
            val kept = sp.getString("viewer", "").orEmpty()
            if (kept.isNotEmpty()) return kept
            return UUID.randomUUID().toString().also { sp.edit { putString("viewer", it) } }
        }
        set(v) = sp.edit { putString("viewer", v) }
}
