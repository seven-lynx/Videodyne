package com.videodyne

import android.app.Application
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import coil.request.ImageRequest
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Headers
import java.util.UUID

/** Where the D-pad focus is while the guide is open. */
enum class Zone { GRID, TOOLBAR }

@OptIn(UnstableApi::class)
open class AppVm(app: Application) : AndroidViewModel(app) {
    val prefs = Prefs(app)
    private val viewer = UUID.randomUUID().toString().take(12)

    // The guide's clock is the server's, not this box's: one `/api/epg` answer measures how far out
    // the device is, which is the difference between the right programme and the wrong one on a
    // stick with no RTC or an NTP that has not synced yet (ServerClock.kt).
    private val serverClock = ServerClock()

    /**
     * Does opening the app tune the last channel? A television does — that is the point of it. A
     * phone does not: every start is an encoder on the server, and opening an app is not watching.
     * The phone flavor overrides this in its own view model.
     */
    open val autoTuneOnLaunch = true
    var api: Api = Api(prefs.server, prefs.key)
        private set

    // ---- state the UI observes ------------------------------------------------
    var server by mutableStateOf(prefs.server)
    var themeId by mutableStateOf(prefs.theme)
    var autoFullscreen by mutableStateOf(prefs.autoFullscreen)
    var allChannels by mutableStateOf<List<Channel>>(emptyList())
    var channels by mutableStateOf<List<Channel>>(emptyList()) // after the filter chips
    var filter by mutableStateOf(ChannelFilter.byId(prefs.filter))
    var zone by mutableStateOf(Zone.GRID)
    var toolbarIdx by mutableIntStateOf(0)                         // 0..filters.size-1 = chips, filters.size = Settings
    var programmes by mutableStateOf<Map<Int, List<Programme>>>(emptyMap())
    var epgFrom by mutableDoubleStateOf(0.0)
    var nowSec by mutableDoubleStateOf(serverClock.now())
    var sel by mutableStateOf(Sel(0, null))
    var viewStart by mutableDoubleStateOf(0.0)          // left edge of the guide timeline (epoch s)
    var playingId by mutableStateOf<Int?>(null)
    var guideVisible by mutableStateOf(true)
    var showSettings by mutableStateOf(false)
    /** The server just joined by a PIN or a key. Read by both settings screens, and by the phone to leave. */
    var justConnected by mutableStateOf<String?>(null)
    var osdUntil by mutableLongStateOf(0L)
    var osdDigits by mutableStateOf("")
    var status by mutableStateOf<String?>(null)    // loading / error text
    var buffering by mutableStateOf(false)         // a channel is selected but not playing yet: shows "Tuning…"
    var detail by mutableStateOf<ItemDetail?>(null)
    var toast by mutableStateOf<String?>(null)
    var paused by mutableStateOf(false)
    var behindSec by mutableDoubleStateOf(0.0)           // how far behind live we are (after pausing / skipping back)
    var serverSettings by mutableStateOf<JsonObject?>(null)
    var settingsNote by mutableStateOf<String?>(null)

    /** Chips that have at least one channel (All is always there), so the row never overflows the screen. */
    val visibleFilters: List<ChannelFilter> get() = ChannelFilter.entries.filter { (it == ChannelFilter.ALL || it == filter || allChannels.any(it.test)) } +
        allChannels.mapNotNull { it.grp }.distinct().sorted().map { ChannelFilter.group(it) }

    val spanSec get() = SPAN_MIN * 60.0
    private var nav = GuideNav(emptyList(), emptyMap())
    private var lastChannelId: Int? = null
    private var digitJob: Job? = null
    private var detailJob: Job? = null
    private var lastBack = 0L
    private var startJob: Job? = null   // the pending stream start, so a burst of channel changes only starts the channel we land on
    private var lastTuneAt = 0L
    private var retries = 0
    private var baselineOffsetMs: Long? = null     // the normal live latency, so "behind live" only counts time we've given up

    // ---- player ----------------------------------------------------------------
    // The server holds a channel's first playlist request until the stream has started (up to ~25 s when it is busy); ExoPlayer's default
    // 8 s read timeout would give up first and just retry, so be more patient. The access key rides on every playlist and segment request
    // as a header, so no URL this app opens carries it (the server only appends ?key= to a playlist that asked with one: src/server.js:747).
    private fun authHeaders(key: String) = if (key.isEmpty()) emptyMap() else mapOf("Authorization" to "Bearer $key")

    // One factory for the player's whole life; connect() sets the key on it and the next data source ExoPlayer creates carries it.
    // Cross-protocol redirects are allowed because the server here is often behind something that canonicalises
    // to https - a tunnel hostname, a reverse proxy - and media3 refuses that redirect by default, which would
    // look like a dead stream on the one setup this app exists for.
    @OptIn(UnstableApi::class)
    private fun createHttpDataSource(key: String) = DefaultHttpDataSource.Factory()
        .setConnectTimeoutMs(10_000).setReadTimeoutMs(30_000)
        .setAllowCrossProtocolRedirects(true)
        .setDefaultRequestProperties(authHeaders(key))

    private val http = createHttpDataSource(api.key)

    // Media audio, and focus is taken: a call or a navigation prompt ducks the channel instead of playing over
    // it, and unplugging the headphones pauses rather than moving the sound to the speaker.
    val player: ExoPlayer = ExoPlayer.Builder(app)
        .setMediaSourceFactory(DefaultMediaSourceFactory(http))
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true,
        )
        .setHandleAudioBecomingNoisy(true)
        .build().apply {
        playWhenReady = true
        addListener(object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                val id = playingId ?: return
                if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                    // paused / rewound for longer than the server buffer: jump back to live
                    seekToDefaultPosition(); prepare(); baselineOffsetMs = null; return
                }
                // live HLS: the server may still be spinning the channel up, or have hiccupped. Keep trying (a little slower each
                // time, at most every 9 s) for as long as this channel is selected, so a blip in the night never leaves an error screen.
                // A 4xx answers the same however often we ask - a withdrawn key, a channel that is gone - so
                // stop and show the sentence instead of spinning: each rejected key is counted by the server.
                val http = (error.cause as? HttpDataSource.InvalidResponseCodeException)?.responseCode
                if (http != null && !Retry.worthRetrying(http)) {
                    stopStream(); playingId = null; buffering = false
                    status = Api.describe(HttpStatus(http), api.base)
                    return
                }
                retries++
                if (retries > 8) status = "Reconnecting… (${error.errorCodeName})"
                viewModelScope.launch { delay(1500L * retries.coerceAtMost(6)); if (playingId == id) startStream(id) }
            }

            override fun onPlaybackStateChanged(state: Int) {
                buffering = playingId != null && (state == Player.STATE_BUFFERING || state == Player.STATE_IDLE)
                if (state == Player.STATE_READY) {
                    retries = 0; status = null
                    if (baselineOffsetMs == null && playWhenReady) baselineOffsetMs = edgeDistanceMs()
                }
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                paused = !playWhenReady
                // the info banner stays up while paused
                osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 4500
            }
        })
    }

    init {
        viewModelScope.launch {
            while (true) {
                delay(1000)
                val off = edgeDistanceMs()
                val base = baselineOffsetMs
                behindSec = if (playingId != null && off != null && base != null) ((off - base) / 1000.0).coerceAtLeast(0.0) else 0.0
            }
        }
        viewModelScope.launch { while (true) { delay(5000); nowSec = serverClock.now() } }
        viewModelScope.launch { while (true) { delay(5 * 60_000L); if (api.base.isNotEmpty()) refresh(false) } }
        if (api.base.isEmpty()) showSettings = true else viewModelScope.launch { refresh(true) }
    }

    /** A poster request for the current server. Coil sends the access key as a header, so the image URL carries none. */
    fun artRequest(item: Int): ImageRequest = ImageRequest.Builder(getApplication())
        .data(api.artUrl(item))
        .headers(Headers.Builder().apply { for ((k, v) in api.headers) add(k, v) }.build())
        .build()

    // ---- data ------------------------------------------------------------------
    suspend fun refresh(initial: Boolean) {
        runCatching {
            if (initial) status = "Loading guide…"
            // ask for the window in the server's own time, so a skewed device clock cannot pull the
            // guide off the programmes the server is actually airing
            val now = serverClock.now().toLong()
            val from = (now / 1800) * 1800 - 2 * 3600
            val ch = api.channels()
            val epg = api.epg(from, from + 14 * 3600)
            allChannels = ch
            programmes = epg.programmes.mapKeys { it.key.toInt() }
            epgFrom = from.toDouble()
            serverClock.sync(epg.now)
            nowSec = serverClock.now()
            rebuildChannels()
            status = if (ch.isEmpty()) "No channels yet — add a library in the Videodyne web UI" else null
            if (initial) {
                var idx = channels.indexOfFirst { it.id == prefs.lastChannel }
                if (idx < 0 && allChannels.any { it.id == prefs.lastChannel }) { applyFilter(ChannelFilter.ALL); idx = channels.indexOfFirst { it.id == prefs.lastChannel } }
                setSel(nav.atNow(idx.coerceAtLeast(0), nowSec), snapView = true)
                if (autoTuneOnLaunch) { if (idx >= 0) tune(idx, fullscreen = true) else guideVisible = true }
            } else {
                val keep = programmes[channels.getOrNull(sel.ch)?.id]?.firstOrNull { it.id == sel.prog?.id }
                setSel(if (keep != null) Sel(sel.ch, keep) else nav.atNow(sel.ch, nowSec), snapView = false)
            }
        }.onFailure { status = "Can't reach ${api.base.ifEmpty { "a server" }}: ${it.message}" }
    }

    /** Apply the filter chip to the full channel list. */
    private fun rebuildChannels() {
        var list = allChannels.filter(filter.test)
        if (list.isEmpty() && filter != ChannelFilter.ALL) { filter = ChannelFilter.ALL; prefs.filter = filter.id; list = allChannels }
        channels = list
        nav = GuideNav(list, programmes)
    }

    fun applyFilter(f: ChannelFilter) {
        filter = f; prefs.filter = f.id
        rebuildChannels()
        setSel(nav.atNow(0, nowSec), snapView = true)
    }

    /**
     * Point the shared selection at a row and a programme without a D-pad — what the phone guide
     * does when a thumb lands on a cell — so the detail request (plot, cast, genres) runs for it.
     */
    fun selectForDetail(index: Int, p: Programme?) = setSel(Sel(index, p), snapView = false)

    private fun setSel(s: Sel, snapView: Boolean) {
        sel = s
        viewStart = if (snapView || viewStart == 0.0) {
            val p = s.prog
            if (p != null && p.airsAt(nowSec)) (nowSec / 1800).toLong() * 1800.0 - 1800 else (p?.start ?: nowSec) - 600
        } else GuideNav.scrollTo(viewStart, spanSec - 600, s.prog)
        detail = null
        detailJob?.cancel()
        // A live or closedown row has no item behind it - the sentinel `item: 0` (src/guide.js:83, :92) - and
        // GET /api/items/0 answers 404, so those rows ask for nothing instead of logging one per tap.
        val id = GuideNav.detailId(s.prog) ?: return
        detailJob = viewModelScope.launch { delay(250); detail = runCatching { api.item(id) }.getOrNull() }
    }

    // ---- connection / settings -----------------------------------------------------
    fun openSettings() { showSettings = true; loadServerSettings() }

    fun connect(newServer: String, newKey: String, onResult: (String?) -> Unit) = viewModelScope.launch {
        val candidate = Api(newServer, newKey.trim())
        // the refusal first: a refused address has no base to show, and its sentence is the whole point
        candidate.refusal?.let { onResult(it); return@launch }
        if (candidate.base.isEmpty()) { onResult("Enter your Videodyne server address"); return@launch }
        runCatching { candidate.channels() }.onFailure {
            onResult(Api.describe(it, candidate.base))
            return@launch
        }
        val changed = candidate.base != api.base || candidate.key != api.key
        prefs.server = candidate.base
        prefs.key = candidate.key
        server = candidate.base
        if (changed) {
            stopWatching()
            api = candidate
            prefs.lastChannel = -1
            // the key travels on the stream's own requests too, so the next data source the player builds must carry it
            http.setDefaultRequestProperties(authHeaders(candidate.key))
        }
        showSettings = false
        justConnected = candidate.base // recorded before the caller is told, so the screen can say it worked
        onResult(null)
        refresh(changed)
    }

    /** The confirmation has been read and the screen has moved: clear it, so it never fires a second time. */
    fun clearJustConnected() { justConnected = null }

    fun setTheme(id: String) { themeId = id; prefs.theme = id }
    fun updateAutoFullscreen(on: Boolean) { autoFullscreen = on; prefs.autoFullscreen = on }

    /**
     * Join a server by the eight characters it is showing (`Api.pair`), then take exactly the path
     * [connect] takes: the key is stored, the player's data source is told about it, and the guide is
     * fetched as the proof that it works. A PIN the server refuses is a sentence on the screen, never a
     * stored key - and eight characters are the whole of the setup for anyone who did not build the server.
     */
    fun pairWithPin(newServer: String, pin: String, onResult: (String?) -> Unit) = viewModelScope.launch {
        val candidate = Api(newServer)
        // the refusal first, and then the shape: neither of those is worth a request
        candidate.refusal?.let { onResult(it); return@launch }
        if (candidate.base.isEmpty()) { onResult("Enter your Videodyne server address"); return@launch }
        Pairing.problem(pin)?.let { onResult(it); return@launch }
        val key = runCatching { candidate.pair(pin) }.getOrElse { e ->
            // The three answers the pair route gives on purpose, said as sentences rather than as numbers:
            // a 409 is "there is nothing to pair", which no other sentence in the app covers.
            val code = generateSequence(e) { it.cause }.filterIsInstance<HttpStatus>().firstOrNull()?.code
            onResult(
                when (code) {
                    409 -> "This server has no password, so there is nothing to pair: set one in Setup ▸ Settings ▸ Security, or enter its access key by hand."
                    401 -> "No pairing is open, or that PIN is not the one on the screen — it may already be spent, or its five minutes may be up. Press \"Pair a device\" on the server again."
                    429 -> "Too many attempts from this device: wait a minute, then try again."
                    else -> Api.describe(e, candidate.base)
                }
            )
            return@launch
        }
        if (key.isEmpty()) { onResult("${candidate.base} answered the PIN without a key — check the PIN on its screen."); return@launch }
        connect(candidate.base, key, onResult)
    }

    fun loadServerSettings() {
        if (api.base.isEmpty()) return
        viewModelScope.launch {
            serverSettings = runCatching { api.settings() }.getOrNull()
            settingsNote = if (serverSettings == null) "Couldn't load the server's settings" else null
        }
    }

    fun serverBool(key: String) = serverSettings?.get(key)?.jsonPrimitive?.booleanOrNull
    fun serverInt(key: String) = serverSettings?.get(key)?.jsonPrimitive?.intOrNull

    /** Change a setting on the server itself (ads, announcements, rescans, pause buffer...). */
    fun setServerSetting(key: String, value: Any) {
        val cur = serverSettings
        val prim: JsonPrimitive = when (value) {
            is Boolean -> JsonPrimitive(value)
            is Number -> JsonPrimitive(value)
            else -> JsonPrimitive(value.toString())
        }
        if (cur != null) {
            serverSettings = JsonObject(cur + (key to prim))
        }
        viewModelScope.launch {
            runCatching { api.putSettings(mapOf(key to value)) }
                .onSuccess { serverSettings = it; settingsNote = "Saved. Changes to ads and announcements re-plan the upcoming schedule." }
                .onFailure { settingsNote = "Couldn't save: ${it.message}"; loadServerSettings() }
        }
    }

    fun scanNow() {
        viewModelScope.launch {
            runCatching { api.scanNow() }.onFailure { settingsNote = "Couldn't start a scan: ${it.message}"; return@launch }
            repeat(60) {
                val s = runCatching { api.scanStatus() }.getOrNull() ?: return@launch
                val running = s["running"]?.jsonPrimitive?.booleanOrNull == true
                settingsNote = if (running) "Scanning: ${s["phase"]?.jsonPrimitive?.contentOrNull ?: ""}…" else "Scan finished"
                if (!running) return@launch
                delay(1500)
            }
        }
    }

    // ---- tuning ----------------------------------------------------------------
    fun tune(index: Int, fullscreen: Boolean = true) {
        val ch = channels.getOrNull(index) ?: return
        if (playingId != ch.id) {
            lastChannelId = playingId
            stopStream()
            playingId = ch.id
            buffering = true
            prefs.lastChannel = ch.id
            retries = 0
            status = null
            // Channel surfing (holding Up/Down) changes channel several times a second, and every stream we start is an encoder on the
            // server. If this change follows another very closely, wait a moment so only the channel we settle on is started.
            val now = System.currentTimeMillis()
            val rapid = now - lastTuneAt < 900
            lastTuneAt = now
            startJob?.cancel()
            if (rapid) startJob = viewModelScope.launch { delay(400); if (playingId == ch.id) startStream(ch.id) }
            else startStream(ch.id)
        }
        if (fullscreen) guideVisible = false
        osdUntil = System.currentTimeMillis() + 4500
    }

    private fun startStream(channelId: Int) {
        baselineOffsetMs = null
        paused = false; behindSec = 0.0
        player.setMediaItem(MediaItem.Builder().setUri(api.liveUrl(channelId, viewer)).setMimeType(MimeTypes.APPLICATION_M3U8)
            .setLiveConfiguration(MediaItem.LiveConfiguration.Builder().setMinPlaybackSpeed(1f).setMaxPlaybackSpeed(1f).build()).build())
        player.prepare()
        player.playWhenReady = true
    }

    private fun stopStream() {
        player.stop(); player.clearMediaItems()
        paused = false; behindSec = 0.0
        playingId?.let { id -> viewModelScope.launch { api.leave(id, viewer) } }
    }

    /**
     * Leave the channel for good: the phone's stop, and a server switch, both end watching here.
     * The pending start is cancelled the way [onBackground] cancels it, so a stop inside the 400 ms
     * tuning window cannot begin the stream it was about to begin.
     */
    fun stopWatching() {
        startJob?.cancel()
        buffering = false
        stopStream()
        playingId = null
    }

    /**
     * Distance from the playback position to the live edge (end of the playlist window), in ms. Our HLS playlist has no wall-clock
     * timestamps, so ExoPlayer's own liveOffset is unavailable; the window length minus the position works instead and grows while paused.
     */
    private fun edgeDistanceMs(): Long? {
        val d = player.duration
        return if (d != C.TIME_UNSET && player.isCurrentMediaItemLive) d - player.currentPosition else null
    }

    // ---- pause / rewind live TV (the server keeps a rolling buffer) ------------------------
    fun togglePause() { if (playingId != null) player.playWhenReady = !player.playWhenReady }

    fun goLive() {
        if (playingId == null) return
        player.seekToDefaultPosition(); player.playWhenReady = true
        behindSec = 0.0
        osdUntil = System.currentTimeMillis() + 4500
    }

    fun seekBy(seconds: Int) {
        if (playingId == null) return
        if (seconds > 0 && behindSec <= seconds + 3) { goLive(); return } // skipping past the live edge = back to live
        player.seekTo((player.currentPosition + seconds * 1000L).coerceAtLeast(0))
        osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 4500
    }

    /** Activity left the foreground: stop pulling video and free the server-side encoder. */
    fun onBackground() { startJob?.cancel(); buffering = false; if (playingId != null) { player.stop(); player.clearMediaItems(); playingId?.let { id -> viewModelScope.launch { api.leave(id, viewer) } } } }

    /** Back in the foreground: rejoin the live stream (we're deliberately *not* paused-in-time, it's TV). */
    private var firstStart = true
    fun onForeground() {
        if (firstStart) { firstStart = false; return } // initial launch is handled by init{}
        playingId?.let { startStream(it) }
        viewModelScope.launch { nowSec = serverClock.now(); if (api.base.isNotEmpty()) refresh(false) }
    }

    private fun playingIndex() = channels.indexOfFirst { it.id == playingId }
    fun currentProgramme(ch: Channel?, at: Double = nowSec) = ch?.let { programmes[it.id]?.firstOrNull { p -> p.airsAt(at) } }
    fun nextProgramme(ch: Channel?, at: Double = nowSec) = ch?.let { programmes[it.id]?.firstOrNull { p -> p.start > at } }

    // ---- keys ------------------------------------------------------------------
    /** @return true if the key was consumed. Called from Activity.dispatchKeyEvent (ACTION_DOWN only). */
    fun onKey(code: Int, repeat: Int): Boolean {
        if (showSettings) return false // the settings screen uses normal focus navigation
        if (allChannels.isEmpty()) {
            return when (code) {
                KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> { openSettings(); true }
                else -> false
            }
        }
        digit(code)?.let { enterDigit(it); return true }
        return if (guideVisible) guideKey(code, repeat) else playerKey(code, repeat)
    }

    private fun playerKey(code: Int, repeat: Int): Boolean {
        val idx = playingIndex()
        when (code) {
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP -> if (repeat == 0 || repeat % 4 == 0) tune(wrap(idx + 1))
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN -> if (repeat == 0 || repeat % 4 == 0) tune(wrap(idx - 1))
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_LAST_CHANNEL -> goLastChannel()
            // Right and OK both take you back to the guide (Right used to, until v0.6 turned it into an info key). Info has its own key.
            KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_BUTTON_Y -> osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 6000
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_BUTTON_A,
            KeyEvent.KEYCODE_BUTTON_SELECT, KeyEvent.KEYCODE_GUIDE, KeyEvent.KEYCODE_TV_DATA_SERVICE -> if (repeat == 0) openGuide() // not again while the key is held
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> togglePause()
            KeyEvent.KEYCODE_MEDIA_PLAY -> if (paused) togglePause()
            KeyEvent.KEYCODE_MEDIA_PAUSE -> if (!paused) togglePause()
            KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD, KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD -> seekBy(-30)
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD, KeyEvent.KEYCODE_MEDIA_STEP_FORWARD -> seekBy(30)
            // a remote that has a stop key leaves the channel the way Back does; a Fire TV remote has none
            KeyEvent.KEYCODE_MEDIA_STOP -> stopAndShowGuide()
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B ->
                if (TvNav.back(playingId != null) == TvNav.Back.STOP) stopAndShowGuide() else return exitPrompt()
            else -> return false
        }
        return true
    }

    private fun goLastChannel() {
        val id = lastChannelId ?: return
        var i = channels.indexOfFirst { it.id == id }
        if (i < 0 && allChannels.any { it.id == id }) { applyFilter(ChannelFilter.ALL); i = channels.indexOfFirst { it.id == id } }
        if (i >= 0) tune(i)
    }

    private fun guideKey(code: Int, repeat: Int): Boolean {
        if (zone == Zone.TOOLBAR) return toolbarKey(code, repeat)
        val now = nowSec
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> setSel(nav.left(sel), false)
            KeyEvent.KEYCODE_DPAD_RIGHT -> setSel(nav.right(sel), false)
            KeyEvent.KEYCODE_DPAD_UP -> {
                val up = nav.up(sel, now)
                // already on the top row: move up into the filter chips / Settings button
                if (up.ch == sel.ch) { zone = Zone.TOOLBAR; toolbarIdx = visibleFilters.indexOf(filter).coerceAtLeast(0) } else setSel(up, false)
            }
            KeyEvent.KEYCODE_DPAD_DOWN -> setSel(nav.down(sel, now), false)
            // rewind / fast-forward step through the filter chips from anywhere in the guide (no need to climb to the top row)
            KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                val list = visibleFilters
                val i = list.indexOf(filter).coerceAtLeast(0)
                applyFilter(list[(i + (if (code == KeyEvent.KEYCODE_MEDIA_REWIND) -1 else 1) + list.size) % list.size])
            }
            KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP -> setSel(nav.vertical(sel, -PAGE, now), false)
            KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN -> setSel(nav.vertical(sel, PAGE, now), false)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                if (repeat == 0) {
                    val ch = channels.getOrNull(sel.ch)
                    // OK on the channel we're already watching = go full screen. Otherwise tune it if the programme is live, or if the
                    // channel is between programmes (adverts / announcement) since it is still on air. Fullscreen follows the setting.
                    if (ch?.id == playingId) guideVisible = false
                    else if (nav.tunable(sel.ch, sel.prog, now)) tune(sel.ch, fullscreen = autoFullscreen)
                }
            }
            KeyEvent.KEYCODE_GUIDE -> if (playingId != null) guideVisible = false
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            KeyEvent.KEYCODE_MEDIA_STOP -> if (playingId != null) stopAndShowGuide() else return false
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> {
                if (playingId != null) {
                    guideVisible = false
                } else {
                    // nothing playing: this is the last way out, and it asks twice like the picture does
                    return exitPrompt()
                }
            }
            else -> return false
        }
        return true
    }

    /** Keys while the focus is on the filter chips (and the Settings button) above the grid. */
    private fun toolbarKey(code: Int, repeat: Int): Boolean {
        val filters = visibleFilters
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> toolbarIdx = (toolbarIdx - 1).coerceAtLeast(0)
            KeyEvent.KEYCODE_DPAD_RIGHT -> toolbarIdx = (toolbarIdx + 1).coerceAtMost(filters.size)
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> zone = Zone.GRID
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (repeat == 0) {
                if (toolbarIdx < filters.size) applyFilter(filters[toolbarIdx]) else openSettings()
            }
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            KeyEvent.KEYCODE_DPAD_UP -> {}
            else -> return false
        }
        return true
    }

    private fun openGuide() {
        guideVisible = true
        zone = Zone.GRID
        val idx = playingIndex().takeIf { it >= 0 } ?: sel.ch
        nowSec = serverClock.now()
        setSel(nav.atNow(idx, nowSec), snapView = true)
    }

    /**
     * Leave the channel and land on the guide: the TV's stop, reached from the picture by Back or by
     * a stop key, and from the guide's own preview. The row the viewer was on keeps the cursor, so
     * the slot they left is where they stopped rather than the top of the grid.
     */
    private fun stopAndShowGuide() {
        val row = playingIndex()
        stopWatching()
        openGuide()
        if (row >= 0) setSel(nav.atNow(row, nowSec), snapView = true)
    }

    /** Back with nothing left to leave: ask once more before the activity closes. */
    private fun exitPrompt(): Boolean {
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) return false // second Back inside 2s -> let the system close the app
        lastBack = now
        toast = "Press Back again to exit"
        viewModelScope.launch { delay(2000); toast = null }
        return true
    }

    private fun wrap(i: Int) = if (channels.isEmpty()) 0 else ((i % channels.size) + channels.size) % channels.size

    private fun digit(code: Int): Int? = when (code) {
        in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> code - KeyEvent.KEYCODE_0
        in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 -> code - KeyEvent.KEYCODE_NUMPAD_0
        else -> null
    }

    private fun enterDigit(d: Int) {
        osdDigits = (osdDigits + d).takeLast(3)
        osdUntil = System.currentTimeMillis() + 2500
        digitJob?.cancel()
        digitJob = viewModelScope.launch {
            delay(1400)
            val n = osdDigits.toIntOrNull()
            osdDigits = ""
            var idx = channels.indexOfFirst { it.number == n }
            if (idx < 0 && allChannels.any { it.number == n }) { applyFilter(ChannelFilter.ALL); idx = channels.indexOfFirst { it.number == n } }
            if (idx >= 0) { setSel(nav.atNow(idx, nowSec), snapView = true); tune(idx, fullscreen = !guideVisible) }
            else osdUntil = 0
        }
    }

    override fun onCleared() {
        player.release()
        super.onCleared()
    }

    companion object {
        const val SPAN_MIN = 200.0 // minutes of guide visible at once
        const val PAGE = 8
    }
}
