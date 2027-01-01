package com.videodyne

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.util.Log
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
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import coil.request.ImageRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel as AskChannel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Headers
import java.util.UUID

/** Where the D-pad focus is while the guide is open. */
enum class Zone { GRID, TOOLBAR, BAND }

/**
 * What the screen is showing: the guide, or the library. A mode rather than a page, because the guide is
 * what Back always returns to and the picture keeps playing across the switch (`public/app.js:241-247`).
 */
enum class Mode { GUIDE, ONDEMAND }


@OptIn(UnstableApi::class)
open class AppVm(app: Application) : AndroidViewModel(app) {
    val prefs = Prefs(app)
    private val viewer = UUID.randomUUID().toString().take(12)

    // The guide's clock is the server's, not this box's: one `/api/epg` answer measures how far out
    // the device is, which is the difference between the right programme and the wrong one on a
    // stick with no RTC or an NTP that has not synced yet (ServerClock.kt).
    private val serverClock = ServerClock()

    /**
     * Does opening the app tune the last channel?
     *
     * No: a launch opens the guide and the last channel is the row the cursor stands on (`FirstRun.start`),
     * because a start that tunes begins an encoder and a picture before anyone asked to watch. A resume is
     * the other case, and `onForeground` rejoins what was playing.
     */
    var api: Api = Api(prefs.server, prefs.key)
        private set

    /**
     * The films this device keeps (`58-anod/a6`). One store for both apps, because what a box keeps is what
     * it keeps: the file is the server's own `/vod/:id/file` bytes on this device's storage, and the same
     * list answers a phone in a tunnel and a television in the other room.
     */
    val store = DownloadStore(app) { api }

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
    /**
     * True while a remote key is being held. The guide and the library read it in the scroll that follows
     * the cursor: a held key jumps to the next window instead of animating, because every repeat cancels the
     * animation the last one started (`ScrollRule`). Written by `onKey` and read only from those coroutines,
     * so it never invalidates a composition.
     */
    var keyHeld by mutableStateOf(false)
        private set
    var guideVisible by mutableStateOf(true)
    var showSettings by mutableStateOf(false)
    /**
     * The address prompt is up because this install has never asked. It is a state of the screen, not a
     * look at `server`: a viewer who skipped the prompt and opens Settings later gets the plain screen.
     */
    var firstRun by mutableStateOf(false)
    /**
     * The free channels, read from the APK's own assets. Non-null is the whole of "this guide is the
     * bundled catalog": there is no server to ask, so the packs stand in for its channel list and a
     * channel plays straight from archive.org (`Catalog`, `tools/catalog.mjs`).
     */
    private var catalogFile: CatalogFile? = null
    /** The archive.org identifier of the item a catalog channel is playing, so its end moves to the next. */
    private var catalogItemId: String? = null
    /** The server just joined by a PIN or a key. Read by both settings screens, and by the phone to leave. */
    var justConnected by mutableStateOf<String?>(null)
    /**
     * The server a request actually reached, cleared when one fails. The connection confirmation reads this
     * rather than the saved address, so a device that has never reached its server shows no tick.
     */
    var connected by mutableStateOf<String?>(null)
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

    // ---- the library: the catalogue as a mode of the guide ----------------------
    var mode by mutableStateOf(Mode.GUIDE)
    var libView by mutableStateOf(LibView.RAILS)
    var libScreen by mutableStateOf("home")                  // home | movies | tv
    var libRows by mutableStateOf<List<Rail>>(emptyList())
    var libCursor by mutableStateOf(LibCursor())
    var libChipZone by mutableStateOf(false)                 // the grid's chips, above its tiles
    var libChip by mutableIntStateOf(0)
    var libItems by mutableStateOf<List<CatalogueRow>>(emptyList())
    var libScope by mutableStateOf(RailScope())
    var libSort by mutableStateOf("title")
    var libFacets by mutableStateOf(Facets())
    var libFilters by mutableStateOf(false)
    /** The term the grid is asked for, the pad while it is up, and the cursor on it. */
    var libQ by mutableStateOf("")
    var libTerm by mutableStateOf("")
    var libSearch by mutableStateOf(false)
    var libPad by mutableStateOf(SearchPad())
    var libFrom by mutableStateOf(LibView.RAILS)             // the page Back returns to from a detail
    var libDetail by mutableStateOf<LibItem?>(null)
    var libPlace by mutableStateOf<Place?>(null)
    var libVerdict by mutableStateOf<Verdict?>(null)
    var libActions by mutableStateOf<List<InfoAction>>(emptyList())
    var libAction by mutableIntStateOf(0)
    var libSeries by mutableStateOf<ShowPage?>(null)
    var libEp by mutableIntStateOf(0)
    var libHeroPlot by mutableStateOf("")
    var libLoading by mutableStateOf(false)
    var libError by mutableStateOf<String?>(null)
    /** The household's saved titles, as the server last answered them: the button's verb, never a client copy. */
    var watchSaved by mutableStateOf<Set<Int>>(emptySet())

    // ---- a file on screen, and the advert break that may be skippable ------------
    var playingVod by mutableStateOf<Vod?>(null)
    var canSkip by mutableStateOf(false)
    /** The last airing answer and its age: a failed question keeps the pill on a break that is still playing. */
    private var airing by mutableStateOf(AiringState())
    /** The clock a failure's hold is measured on; the VM's own, so a JVM test can read the rule directly. */
    private val airingClock: () -> Long = { android.os.SystemClock.elapsedRealtime() }
    /**
     * What the Skip ads pill is right now, read by the phone on every pass: the server's `canSkip` while it
     * stands, the dimmed ending state while the picture is still inside a break the answer closed, and
     * nothing otherwise (`SkipPill.state`). Compose reads this, so the age of the answer is read with it.
     */
    val skipPill: SkipPill.State
        get() {
            val now = airingClock()
            return airing.pill(onChannel = playingId != null && playingVod == null, covered = false, behindSec = behindSec, nowMs = now)
        }
    /** Whether the rotation on air may be cut to its next track: the server's answer, never a clock of ours. */
    var canNext by mutableStateOf(false)
    /** A question about the airing is in flight; set by the one worker that asks, read by `AiringPoll.due`. */
    private var airingPending = false
    private val airingAsk = AskChannel<AiringPoll.Reason>(AskChannel.CONFLATED)
    var sheet by mutableStateOf<Sheet?>(null)

    // ---- the station page: its own cursor and its own scale ------------------------------
    var bandCh by mutableIntStateOf(0)
    var bandCell by mutableIntStateOf(0)

    // ---- the file's own tracks, and the choice the menu makes ---------------------
    var vodTracks by mutableStateOf<Tracks?>(null)
    var vodSel by mutableStateOf(TrackSel())
    var vodMenu by mutableStateOf(false)
    /**
     * The open track menu as one value (`LiveTracks.TrackRows`): a film's own streams and a live channel's
     * master renditions are the same two columns to a viewer. [menuLive] says which source built them, so a
     * take goes to the file's probe choice or to a Media3 track override.
     */
    var menuRows by mutableStateOf(TrackRows())
    var menuLive by mutableStateOf(false)
    /** The live audio pick the banner offers to put back, until its line goes away. */
    var menuUndo by mutableStateOf<TrackUndo?>(null)
    /** The rate a film plays at: 1x until the viewer steps it, and kept through a pause, a seek and the next episode. */
    var vodSpeed by mutableStateOf(1f)
    /** What the next episode keeps: the tracks the choice was made against, and the choice. */
    var vodCarry by mutableStateOf<VodCarry?>(null)

    // ---- the end of an episode: the card that names the one after it -----------------
    /** The episode after the file on screen, once the series behind it is known. */
    var vodNext by mutableStateOf<Episode?>(null)
    /** The card is up over the stopped picture; `cardSel` is Play now (0) or Cancel (1). */
    var upNext by mutableStateOf<Episode?>(null)
    var cardSel by mutableIntStateOf(0)
    /** The item whose end already offered its next one, so a seek back to the end cannot ask twice. */
    private var nextUpFor: Int? = null

    // ---- what this device keeps (`58-anod/a6`) -----------------------------------
    /** The rows the downloads list draws: what is kept, what is still arriving, and why one was refused. */
    var downloads by mutableStateOf(emptyList<Download>())
    /** Bytes on disk for a transfer in flight, kept apart from the index so a bar moves without a file read. */
    var downloadArrived by mutableStateOf<Map<Int, Long>>(emptyMap())

    // Every field the block below reads has to be declared ABOVE it. Kotlin runs property initializers and
    // `init` blocks in textual order, so a field further down is still `null` here - `syncRows()` read
    // `serverRows` that way and threw in the constructor on every launch (#286), which no gate catches because
    // no Android unit test can construct an `AndroidViewModel`.
    private var serverRows: List<Rail> = emptyList()      // the rails the server composed; `libRows` is these behind the kept shelf

    /**
     * The network this device is on, watched (#303). A name is answered by whichever network the device is on, so
     * a move to another one rebuilds the client and the next request resolves the name again; a literal cannot
     * move, so it is left alone. Declared above the `init` block that registers the callback, for the reason in
     * the comment above it - a field declared below is still null there (#286).
     */
    private val connectivity = app.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val netWatch = NetWatch()
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        // `onAvailable` is the network a request would use from now on. The first notice is the one the app
        // started on, and `netWatch` spends it before anything is touched - which also keeps this safe if a
        // framework ever delivers that first one synchronously, while `http` further down is still unset.
        override fun onAvailable(network: Network) {
            if (!netWatch.moved() || !api.followsNetwork) return
            api = Api(prefs.server, prefs.key)
            http.setDefaultRequestProperties(authHeaders(api.key))
            viewModelScope.launch { refresh(false) }
        }
    }

    init {
        store.onChange = { downloads = store.list(); syncRows() } // a kept film joins the shelf the moment its file lands
        store.onProgress = { item, have -> downloadArrived = downloadArrived + (item to have) }
        store.onFail = { d, why -> toast = "${d.title}: $why" }
        // `index.json` is read off Main. The list draws a frame later; the guide does not wait for it, and
        // a kept film arriving still reaches `onChange` on the store's own scope (`159-android-perf/04`).
        viewModelScope.launch {
            downloads = withContext(Dispatchers.Default) { store.list() }
            syncRows()
        }
        connectivity.registerDefaultNetworkCallback(networkCallback)
    }


    /** The station page: the two chips whose rows run on `MusicBand`'s own axis. */
    val musicPage: Boolean get() = filter == ChannelFilter.MUSIC || filter == ChannelFilter.RADIO

    /** Chips that have at least one channel (All is always there), so the row never overflows the screen. */
    val visibleFilters: List<ChannelFilter> get() {
        val groups = allChannels.mapNotNull { it.grp }.distinct().sorted().map { ChannelFilter.group(it) }
        val drawn = ChannelFilter.entries.filter { ChannelFilter.shown(it, filter, allChannels.any(it.test)) }
        // a group chip in force keeps its place in the strip even when the list no longer names the group
        val kept = if (ChannelFilter.entries.none { it == filter } && groups.none { it == filter }) groups + filter else groups
        return drawn + kept
    }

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
    private var skipResumeAtMs = 0L                // the edge read at a skip press: where the hop resumes; 0 = nothing armed
    private var libTicket = 0                      // the answer that decides whose page lands: a slow page must not overwrite a later click's
    private var deleteArm: Pair<Int, Long>? = null        // a held OK armed a delete on a kept film: its item, and when that lapses
    private val heroPlots = mutableMapOf<Int, String>()  // one line of plot per hero, asked once per item
    private var lastVodReport = 0.0                // seconds, in the film's own clock
    private var vodResume: Pair<Int, Double>? = null     // where to come back to after the activity was in the background


    // ---- player ----------------------------------------------------------------
    // The server holds a channel's first playlist request until the stream has started (up to ~25 s when it is busy); ExoPlayer's default
    // 8 s read timeout would give up first and just retry, so be more patient. The access key rides on every playlist and segment request
    // as a header, so no URL this app opens carries it (the server only appends ?key= to a playlist that asked with one: src/server.js:753).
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

    // The live speed control: closes the 1.2x catch-up band for a picture the viewer placed behind the
    // edge, and reads its flag on the playback thread while AppVm sets it on the main one (#305).
    private val liveSpeed = LiveSpeed()

    // Media audio, and focus is taken: a call or a navigation prompt ducks the channel instead of playing over
    // it, and unplugging the headphones pauses rather than moving the sound to the speaker.
    // `DefaultDataSource` wraps the HTTP factory rather than replacing it: a channel and a stream are still
    // fetched over the network with the key as a header, and a film this device keeps is a `file:` uri that
    // only the file half of that resolver can open (`58-anod/a6`).
    // Built on the first tune, not in the constructor: opening the audio stack and the codecs is work the
    // first frame has no use for while nothing is playing (`159-android-perf/04`). The first read is
    // `tune`, on Main, and every earlier reader is guarded by `playingId`/`playingVod`.
    private val playerRef = lazy { buildPlayer() }

    /** The one player, built the first time something is tuned. */
    val player: ExoPlayer get() = playerRef.value

    @OptIn(UnstableApi::class)
    private fun buildPlayer(): ExoPlayer = ExoPlayer.Builder(getApplication<Application>())
        .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(getApplication<Application>(), http)))
        .setLivePlaybackSpeedControl(liveSpeed)
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true,
        )
        .setHandleAudioBecomingNoisy(true)
        .build().apply {
        playWhenReady = true
        addListener(object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                // A file that will not play is one answer a retry cannot change: the server's verdict was
                // already read, so say which it was rather than re-opening a channel that was never on.
                if (playingVod != null) {
                    stopVod()
                    guideVisible = true
                    status = "Couldn't play that file: ${error.errorCodeName}"
                    return
                }
                val id = playingId ?: return
                if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                    // paused / rewound for longer than the server buffer: jump back to live
                    seekToDefaultPosition(); prepare(); baselineOffsetMs = null; liveSpeed.held = false; return
                }
                // live HLS: the server may still be spinning the channel up, or have hiccupped. Keep trying (a little slower each
                // time, at most every 9 s) for as long as this channel is selected, so a blip in the night never leaves an error screen.
                // A 4xx answers the same however often we ask - a withdrawn key, a channel that is gone - so
                // stop and show the sentence instead of spinning: each rejected key is counted by the server.
                val invalid = error.cause as? HttpDataSource.InvalidResponseCodeException
                val http = invalid?.responseCode
                // ...except a segment, which 404s when the rolling window moved on under a pause, a rewind or a
                // picture that had drifted: the channel is still on air, so go back to the edge and keep it
                if (Retry.behindLive(invalid?.dataSpec?.uri?.toString(), http)) {
                    seekToDefaultPosition(); prepare(); baselineOffsetMs = null; liveSpeed.held = false; return
                }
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
                buffering = (playingId != null || playingVod != null) && (state == Player.STATE_BUFFERING || state == Player.STATE_IDLE)
                if (state == Player.STATE_READY) {
                    retries = 0; status = null
                    // "behind live" is a live measure: a file's own clock has no edge to be behind
                    if (playingVod == null && baselineOffsetMs == null && playWhenReady) baselineOffsetMs = edgeDistanceMs()
                }
                // the end of an episode: a card naming the one after it, over the stopped picture. Nothing
                // plays by itself - a file is something the viewer asks for - so the card waits for a press.
                if (state == Player.STATE_ENDED) {
                    if (playingVod == null && playingId != null && api.base.isEmpty()) { advanceCatalog(); return }
                    val v = playingVod
                    val next = UpNext.card(v?.item ?: 0, vodNext, nextUpFor)
                    if (v != null && next != null) {
                        nextUpFor = v.item
                        upNext = next
                        cardSel = 0
                        osdUntil = 0
                    }
                }
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                paused = !playWhenReady
                if (paused && playingId != null) {
                    holdChannel() // a paused picture asks the server to keep the channel
                    liveSpeed.held = true // a resumed picture plays at 1x from where it paused, not 1.2x (#305)
                }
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
                // a skipped break: move to where the program resumed, once the window carries a cushion
                // past the cut. Hopping at the cut itself would park the picture with no buffer in front of
                // an encoder that has gone back to 1x - the web player waits the same way (`hopPastBreak`).
                val cut = skipResumeAtMs
                if (playingId != null && LiveRules.hopReady(player.duration, cut)) {
                    skipResumeAtMs = 0
                    player.seekTo(cut)
                    baselineOffsetMs = null
                    behindSec = 0.0
                    liveSpeed.held = false // the hop lands at the new run's edge: the band is armed again
                }
            }
        }
        viewModelScope.launch { while (true) { delay(5000); nowSec = serverClock.now() } }
        viewModelScope.launch { while (true) { delay(5 * 60_000L); if (api.base.isNotEmpty()) refresh(false) else if (catalogFile != null) buildCatalogGuide(false) } }
        // a file reports its place every ten seconds, so a title watched here resumes in the browser too -
        // the cadence the web client keeps (`public/app.js:660-668`)
        viewModelScope.launch {
            while (true) {
                delay(1000)
                val v = playingVod ?: continue
                val at = VodRules.position(v.base, player.currentPosition)
                if (VodRules.periodAt(at, lastVodReport)) reportVod(v, at)
            }
        }
        // is an advert break on air on the channel we are watching, and may it be cut? The server answers
        // both, every three seconds while a channel plays, and nothing while a file does (`src/skip.js`). A
        // tune, a resume and a settled skip ask at once rather than waiting out the interval: a break forty
        // seconds long cannot be seen for a third of it (`AiringPoll`).
        viewModelScope.launch {
            while (true) {
                delay(AiringPoll.INTERVAL_MS)
                val id = playingId
                if (!AiringPoll.asks(channel = id != null, film = playingVod != null, server = api.base.isNotEmpty())) {
                    if (canSkip) canSkip = false
                    if (canNext) canNext = false
                    airingPending = false // a picture that left takes its pending question with it
                    continue
                }
                pollAiring(id!!)
            }
        }
        // The one question a tune, a resume or a settled skip asks now. It never waits for the loop, and it
        // never stacks: a question already in flight answers the same break, and the next ask finds it so.
        viewModelScope.launch {
            for (why in airingAsk) {
                val id = playingId ?: continue
                if (playingVod != null || api.base.isEmpty()) continue
                if (!AiringPoll.due(reason = why, pending = airingPending)) continue
                pollAiring(id)
            }
        }

        // The address prompt belongs to the very first start of an install, not to every start that has
        // no server: the flag is kept before the screen opens, so Back on it lands on the guide and the
        // next launch does not ask again (FirstRun.asks). A configured server is read as before.
        // A viewer with no server gets the free channels every install carries, whether this start asks for
        // an address or not: the prompt is a screen over a guide that is already there, and Back leaves the
        // viewer on the catalog rather than on an empty grid. `FirstRun.asks` still asks once, and only once.
        if (api.base.isEmpty()) {
            status = "Loading the free channels…"
            viewModelScope.launch { loadCatalog() }
        }
        val ask = FirstRun.asks(api.base, prefs.firstRunSeen)
        if (!prefs.firstRunSeen) prefs.firstRunSeen = true
        if (ask) {
            firstRun = true
            showSettings = true
        } else if (api.base.isNotEmpty()) {
            viewModelScope.launch { refresh(true) }
        }
    }

    /** A poster request for the current server. Coil sends the access key as a header, so the image URL carries none. */
    fun artRequest(item: Int): ImageRequest = ImageRequest.Builder(getApplication())
        .data(api.artUrl(item))
        .headers(Headers.Builder().apply { for ((k, v) in api.headers) add(k, v) }.build())
        .build()

    /**
     * What a poster is drawn from: the file saved beside a kept film, so the shelf of them draws with the
     * server off, or the server's own art for anything else (`58-anod/b1`).
     */
    fun artFor(posterId: Int?): Any? {
        val id = posterId ?: return null
        if (id <= 0) return null
        downloads.firstOrNull { it.item == id }?.let { d -> store.posterOf(d)?.let { return it } }
        return artRequest(id)
    }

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
            rebuildChannels(initial)
            status = if (ch.isEmpty()) "No channels yet — add a library in the Videodyne web UI" else null
            if (initial) {
                var idx = channels.indexOfFirst { it.id == prefs.lastChannel }
                if (idx < 0 && allChannels.any { it.id == prefs.lastChannel }) {
                    applyFilter(ChannelFilter.forChannel(allChannels.first { it.id == prefs.lastChannel }))
                    idx = channels.indexOfFirst { it.id == prefs.lastChannel }
                }
                setSel(nav.atNow(idx.coerceAtLeast(0), nowSec), snapView = true)
            } else {
                val keep = programmes[channels.getOrNull(sel.ch)?.id]?.firstOrNull { it.id == sel.prog?.id }
                setSel(if (keep != null) Sel(sel.ch, keep) else nav.atNow(sel.ch, nowSec), snapView = false)
            }
        }.onSuccess { connected = api.base }.onFailure {
            connected = null
            status = Api.describe(it, api.base)
        }
    }

    /**
     * The guide from the bundled catalog: the packs as channels, and their rows as programmes.
     *
     * This is the whole of the no-server guide. Nothing here reads a clock of its own - `Catalog.airingAt`
     * counts from the file's pinned epoch, so the guide and a player on two devices draw the same item in
     * the same slot. A viewer with no server has no ffmpeg, so a channel is one archive.org file.
     */
    private suspend fun loadCatalog() {
        // The asset is parsed off Main: on a fresh install this is the first frame's whole delay
        // (`159-android-perf/04`). The state below is written back on the caller's dispatcher.
        val file = withContext(Dispatchers.Default) {
            runCatching { Catalog.read(getApplication()) }.getOrNull()
        }
        if (file == null || file.schema != Catalog.SCHEMA || file.channels.isEmpty()) {
            // a missing or newer file is said out loud rather than drawn as an empty guide
            status = "The free channels are missing from this build · open Settings to add a server"
            return
        }
        catalogFile = file
        allChannels = file.channels.mapIndexed { i, pack -> Catalog.channel(i, pack) }
        status = null
        buildCatalogGuide(initial = true)
    }

    /** Rebuild the catalog's window around now: the half-hour-aligned left edge, and fourteen hours ahead. */
    private suspend fun buildCatalogGuide(initial: Boolean) {
        val file = catalogFile ?: return
        val now = serverClock.now()
        val from = (now.toLong() / 1800) * 1800 - 2 * 3600 // the same window `refresh` asks the server for
        programmes = withContext(Dispatchers.Default) { Catalog.guide(file, from.toDouble(), from + 14 * 3600.0) }
        epgFrom = from.toDouble()
        nowSec = now
        rebuildChannels(initial)
        if (initial) {
            val idx = channels.indexOfFirst { it.id == prefs.lastChannel }
            // a launch opens the guide with the last channel's row under the cursor (`FirstRun.start`):
            // OK is the press that tunes it, so no encoder starts before the viewer asks
            setSel(nav.atNow(idx.coerceAtLeast(0), nowSec), snapView = true)
        } else {
            val keep = programmes[channels.getOrNull(sel.ch)?.id]?.firstOrNull { it.id == sel.prog?.id }
            setSel(if (keep != null) Sel(sel.ch, keep) else nav.atNow(sel.ch, nowSec), snapView = false)
        }
    }

    /** Apply the filter chip to the full channel list. */
    private fun rebuildChannels(initial: Boolean = false) {
        // the chip is the viewer's: only a first load may move it onto a page the list actually holds
        val kept = ChannelFilter.restored(filter, allChannels, initial)
        if (kept != filter) { filter = kept; prefs.filter = kept.id }
        val list = allChannels.filter(filter.test)
        channels = list
        nav = GuideNav(list, programmes)
        if (musicPage && zone == Zone.GRID) zone = Zone.BAND
        else if (!musicPage && zone == Zone.BAND) zone = Zone.GRID
    }

    fun applyFilter(f: ChannelFilter) {
        filter = f; prefs.filter = f.id
        rebuildChannels()
        zone = if (musicPage) Zone.BAND else Zone.GRID
        if (musicPage) resetBandCursor()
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
    fun openSettings() { firstRun = false; showSettings = true; loadServerSettings() }

    fun connect(newServer: String, newKey: String, onResult: (String?) -> Unit) = viewModelScope.launch {
        val candidate = Api(newServer, newKey.trim())
        // the refusal first: a refused address has no base to show, and its sentence is the whole point
        candidate.refusal?.let { onResult(it); return@launch }
        if (candidate.base.isEmpty()) { onResult("Enter your Videodyne server address"); return@launch }
        // A name typed with no port carries the scheme's default - 443 - which this server does not hold, so
        // every door `candidates` names is tried in its order and the first that answers is the one kept. The
        // first failure is the one reported, because it is the address the owner typed.
        var reachedDoor: Api? = null
        var why: Throwable? = null
        for (base in Api.parse(newServer).tries) {
            val door = if (base == candidate.base) candidate else Api(base, newKey.trim())
            if (door.refusal != null) continue
            val failure = runCatching { door.channels() }.exceptionOrNull()
            if (failure == null) { reachedDoor = door; break }
            if (why == null) why = failure
        }
        val reached = reachedDoor ?: run {
            onResult(Api.describe(why ?: IllegalStateException(), candidate.base))
            return@launch
        }
        val changed = reached.base != api.base || reached.key != api.key
        prefs.server = reached.base
        prefs.key = reached.key
        server = reached.base
        if (changed) {
            stopWatching()
            api = reached
            prefs.lastChannel = -1
            // the key travels on the stream's own requests too, so the next data source the player builds must carry it
            http.setDefaultRequestProperties(authHeaders(reached.key))
        }
        showSettings = false
        firstRun = false
        connected = reached.base
        justConnected = reached.base // recorded before the caller is told, so the screen can say it worked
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
                    409 -> "This server has no password, so there is nothing to pair: set one in Setup ▸ Access, or enter its access key by hand."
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
    /** A setting the server keeps as a word rather than a number: `subtitleMode`, for one. */
    fun serverText(key: String) = serverSettings?.get(key)?.jsonPrimitive?.contentOrNull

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
                .onSuccess {
                    serverSettings = it
                    settingsNote = "Saved. Changes to ads and announcements re-plan the upcoming schedule."
                    // both assignment keys decide which channel a title lands on, so the guide is read again
                    if (Assignments.replans(key)) {
                        settingsNote = "Saved. The guide is being read again with the new plan."
                        refresh(false)
                    }
                }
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
        if (playingVod != null) stopVod()   // a channel replaces the file: the place is written before the source is dropped
        if (playingId != ch.id) {
            vodMenu = false // a menu over the channel it was opened on is not a menu over the next one
            menuUndo = null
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

    /**
     * Ask the server about the break on air, once. `pending` holds the loop off while an answer is on its way,
     * so a tune and a resume that follow each other answer the same break with one request.
     */
    private suspend fun pollAiring(id: Int) {
        airingPending = true
        val answer = runCatching { api.airing(id) }.getOrNull()
        airingPending = false
        if (answer == null) {
            // A question that failed is not a "no". Keep the last answer while the hold stands and say so
            // in the log - never the key, never the address, only the channel and the reason.
            airing = airing.next(null, airingClock())
            Log.w(TAG, "airing question failed for channel $id; holding the last answer (${airing.failed})")
        } else {
            airing = airing.next(answer, airingClock())
        }
        if (playingId == id) {
            val now = airingClock()
            val onChannel = playingVod == null
            canSkip = SkipPill.visible(airing.pill(onChannel = onChannel, covered = false, behindSec = behindSec, nowMs = now))
            canNext = NextSong.offered(answer)
        }
    }

    /** Ask about the airing now, outside the loop: a tune, a resume, or a skip that has settled. */
    private fun askAiring(why: AiringPoll.Reason) {
        airingAsk.trySend(why)
    }

    private fun startStream(channelId: Int) {
        skipResumeAtMs = 0
        baselineOffsetMs = null
        paused = false; behindSec = 0.0
        canNext = false
        canSkip = false // the last channel's break is not this one's
        airing = AiringState() // nor is its answer: a stale "yes" must not put the pill on a new tune
        askAiring(AiringPoll.Reason.TUNE) // and this channel's answer, now rather than at the loop's next turn
        liveSpeed.held = false
        val file = catalogFile
        if (api.base.isEmpty() && file != null) {
            // no server and no ffmpeg: the channel is one pinned archive.org file, and the schedule says
            // which one is on air. A progressive MP4 is not live, so the pause, seek and edge arithmetic
            // above all read it correctly as a file with its own clock.
            val pack = file.channels.getOrNull(channelId - Catalog.ID_BASE - 1)
            val air = pack?.let { Catalog.airingAt(it, serverClock.now(), file.epoch) }
            if (air == null) {
                playingId = null; buffering = false
                status = "Nothing is on this channel"
                return
            }
            playCatalog(air.item, channelId)
            return
        }
        player.setMediaItem(LiveRules.liveItem(api.liveUrl(channelId, viewer)))
        player.prepare()
        player.playWhenReady = true
    }

    /** One catalog item on the player, from the download address its identifier and file build. */
    private fun playCatalog(item: CatalogItem, channelId: Int) {
        catalogItemId = item.id
        player.setMediaItem(MediaItem.fromUri(Catalog.url(item)))
        player.prepare()
        player.playWhenReady = true
    }

    /**
     * A catalog item ended: the next one starts.
     *
     * The schedule's slot should end with the file, but a runtime measured by archive.org can be a few
     * seconds off, so this asks the schedule first - if the clock already moved on, that is the item to
     * play - and falls back to the next row of the pack when the file ended inside its own slot.
     */
    private fun advanceCatalog() {
        val id = playingId ?: return
        val file = catalogFile ?: return
        val pack = file.channels.getOrNull(id - Catalog.ID_BASE - 1) ?: return
        if (pack.items.isEmpty()) return
        val air = Catalog.airingAt(pack, serverClock.now() + 1.0, file.epoch)
        val next = if (air != null && air.item.id != catalogItemId) air.item
        else pack.items[(pack.items.indexOfFirst { it.id == catalogItemId } + 1).mod(pack.items.size)]
        playCatalog(next, id)
    }

    /**
     * Tell the server this channel is paused, once.
     *
     * A viewer is counted by the playlist request the server answers and is forgotten 25 seconds after the
     * last one, which stops the encoder and deletes the window the pause was building. A timer here would not
     * survive a sleeping phone - Doze suspends it - so the request carries a hold instead: the server owns the
     * duration (`pauseBufferMinutes`), and the next ordinary request ends it.
     */
    private fun holdChannel() {
        val id = playingId ?: return
        if (api.base.isEmpty()) return // a catalog file has no server to hold an encoder for
        viewModelScope.launch { runCatching { api.hold(id, viewer) } }
    }

    private fun stopStream() {
        player.stop(); player.clearMediaItems()
        paused = false; behindSec = 0.0
        skipResumeAtMs = 0
        liveSpeed.held = false
        canNext = false
        catalogItemId = null
        playingId?.let { id -> if (api.base.isNotEmpty()) viewModelScope.launch { api.leave(id, viewer) } }
    }

    /**
     * Leave the channel for good: the phone's stop, and a server switch, both end watching here.
     * The pending start is cancelled the way [onBackground] cancels it, so a stop inside the 400 ms
     * tuning window cannot begin the stream it was about to begin.
     */
    fun stopWatching() {
        startJob?.cancel()
        buffering = false
        vodMenu = false
        menuUndo = null
        if (playingVod != null) stopVod()
        stopStream()
        playingId = null
        canSkip = false
        airing = AiringState()
        canNext = false
    }

    /**
     * Distance from the playback position to the live edge (end of the playlist window), in ms. Our HLS playlist has no wall-clock
     * timestamps, so ExoPlayer's own liveOffset is unavailable; the window length minus the position works instead and grows while paused.
     */
    private fun edgeDistanceMs(): Long? {
        // No tune, no player: asking an unbuilt one would construct it on whatever coroutine runs the tick.
        if (playingId == null || playingVod != null) return null
        val d = player.duration
        return if (d != C.TIME_UNSET && player.isCurrentMediaItemLive) d - player.currentPosition else null
    }

    // ---- pause / rewind live TV (the server keeps a rolling buffer) ------------------------
    fun togglePause() { if (playingId != null || playingVod != null) player.playWhenReady = !player.playWhenReady }

    /**
     * Whether what is playing is the server's live channel. A kept film and a catalog file are both
     * finished things, so the live-only rules - the edge, the pause hold, the 1.2x band - stay off them.
     */
    private val liveChannel: Boolean get() = playingVod == null && playingId != null && catalogItemId == null

    fun goLive() {
        if (playingVod != null) return // a file has no live edge to return to
        if (playingId == null) return
        if (!liveChannel) { player.playWhenReady = true; osdUntil = System.currentTimeMillis() + 4500; return } // a catalog file resumes where it is; there is no edge to return to
        player.seekToDefaultPosition(); player.playWhenReady = true
        skipResumeAtMs = 0
        behindSec = 0.0
        liveSpeed.held = false // the viewer returned it to live: the 1.2x band may close drift again
        osdUntil = System.currentTimeMillis() + 4500
    }

    fun seekBy(seconds: Int) {
        // a file seeks by the same keys inside its own length, and has no edge to skip past
        if (playingVod != null) {
            player.seekTo((player.currentPosition + seconds * 1000L).coerceAtLeast(0))
            osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 4500
            return
        }
        if (playingId == null) return
        if (liveChannel && seconds > 0 && behindSec <= seconds + 3) { goLive(); return } // skipping past the live edge = back to live
        player.seekTo((player.currentPosition + seconds * 1000L).coerceAtLeast(0))
        liveSpeed.held = true // the seek is honoured at 1x until the viewer returns to live (#305)
        osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 4500
    }

    /**
     * Activity left the foreground: stop pulling video and free the server-side encoder. A file reports its
     * place first - that is what lets the same title come back where it was, here or in a browser.
     */
    fun onBackground() {
        startJob?.cancel(); buffering = false; canSkip = false; canNext = false
        playingVod?.let { v ->
            val at = VodRules.position(v.base, player.currentPosition)
            stopVod()
            vodResume = v.item to at
        }
        if (playingId != null) { player.stop(); player.clearMediaItems(); playingId?.let { id -> if (api.base.isNotEmpty()) viewModelScope.launch { api.leave(id, viewer) } } }
    }

    /** Back in the foreground: rejoin the live stream (we're deliberately *not* paused-in-time, it's TV). */
    private var firstStart = true
    fun onForeground() {
        if (firstStart) { firstStart = false; return } // initial launch is handled by init{}
        playingId?.let { startStream(it) } // startStream asks for this channel's airing: a break may have begun while away
        vodResume?.let { (item, at) -> vodResume = null; playVod(item, at) }
        viewModelScope.launch { nowSec = serverClock.now(); if (api.base.isNotEmpty()) refresh(false) else if (catalogFile != null) buildCatalogGuide(false) }
    }

    private fun playingIndex() = channels.indexOfFirst { it.id == playingId }
    fun currentProgramme(ch: Channel?, at: Double = nowSec) = ch?.let { programmes[it.id]?.firstOrNull { p -> p.airsAt(at) } }
    fun nextProgramme(ch: Channel?, at: Double = nowSec) = ch?.let { programmes[it.id]?.firstOrNull { p -> p.start > at } }

    // ---- the music page ----------------------------------------------------------
    /** The music and radio channels in the filter, by the rule the chips use (`medium || kind`). */
    fun bandChannels(): List<Channel> = MusicBand.channels(channels)

    private val bandSheet = BandCache()

    /**
     * One channel's boxes across the page's window: every programme's tracks, clipped and in time order.
     * The answer is cached per (channel, window) and shared by the paint and the key handler, so asking
     * for the same row twice - which `MusicPage` and `bandKey` do - sorts it once (`159-android-perf/05`).
     */
    fun bandCells(ch: Channel): List<BandCell> = bandSheet.cells(
        ch, programmes, nowSec - MusicBand.BEFORE, nowSec + MusicBand.AFTER,
    )

    /** The start label a box draws, formatted once per start in the window. */
    fun bandLabel(cell: BandCell): String = bandSheet.label(cell)

    /** The cursor lands on the first station's box on air. */
    private fun resetBandCursor() {
        bandCh = 0
        val ch = bandChannels().firstOrNull() ?: return
        bandCell = bandCells(ch).indexOfFirst { it.start <= nowSec && it.end > nowSec }.coerceAtLeast(0)
    }

    /** The grid selection follows the page's cursor, so the header names the station the remote is on. */
    private fun bandSelection() {
        val ch = bandChannels().getOrNull(bandCh) ?: return
        val row = channels.indexOfFirst { it.id == ch.id }
        if (row >= 0) setSel(Sel(row, currentProgramme(ch)), snapView = false)
    }

    /** A held OK's card: the programme that holds the box's track, asked about - the half hour's own card. */
    fun openBandCell() {
        val ch = bandChannels().getOrNull(bandCh) ?: return
        val cell = bandCells(ch).getOrNull(bandCell) ?: return
        val prog = programmes[ch.id].orEmpty().firstOrNull { it.id == cell.program } ?: return
        val row = channels.indexOfFirst { it.id == ch.id }
        if (row >= 0) setSel(Sel(row, prog), snapView = false)
        zone = if (musicPage) Zone.BAND else Zone.GRID
        openSheet(prog)
    }

    // ---- keys ------------------------------------------------------------------
    /** @return true if the key was consumed. Called from Activity.dispatchKeyEvent (ACTION_DOWN only). */
    fun onKey(code: Int, repeat: Int): Boolean {
        // `keyHeld` is set before any surface looks, so the scroll that answers this press knows whether the
        // key is being held: a held key jumps, a single press animates (`ScrollRule`).
        keyHeld = repeat > 0
        if (showSettings) return false // the settings screen uses normal focus navigation
        if (sheet != null) return sheetKey(code, repeat) // the sheet over the guide owns Back, OK and the arrows
        // the station page has its own cursor: one box per track, one press for its card
        if (zone == Zone.BAND && mode == Mode.GUIDE && guideVisible) return bandKey(code, repeat)
        if (allChannels.isEmpty() && mode == Mode.GUIDE) {
            return when (code) {
                KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> { openSettings(); true }
                else -> false
            }
        }
        // A file is its own transport: OK is not a channel key, the arrows scrub the picture, and a stop
        // leaves it the way Back does (public/keymap.js FILM).
        if (playingVod != null && !guideVisible) return filmKey(code, repeat)
        // A digit is a channel number, and the library has no channel to number (public/keymap.js ONDEMAND)
        if (mode == Mode.GUIDE) digit(code)?.let { enterDigit(it); return true }
        if (mode == Mode.ONDEMAND) return if (guideVisible) libraryKey(code, repeat) else playerKey(code, repeat)
        return if (guideVisible) guideKey(code, repeat) else playerKey(code, repeat)
    }

    private fun playerKey(code: Int, repeat: Int): Boolean {
        val idx = playingIndex()
        if (vodMenu) return trackKey(code, repeat) // the track menu over a channel owns the keys while it is open
        when (code) {
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP -> if (repeat == 0 || repeat % 4 == 0) tune(wrap(idx + 1))
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN -> if (repeat == 0 || repeat % 4 == 0) tune(wrap(idx - 1))
            // The arrows scrub the buffer, as they do on the web (`public/keymap.js` PLAYER) and on the
            // Roku (`keys_player.brs`): a Fire TV remote carries no rewind or fast-forward key, so a seek
            // only the media keys answer is a transport the viewer cannot reach (owner, 2026-12-30).
            KeyEvent.KEYCODE_DPAD_LEFT -> seekBy(-30)
            KeyEvent.KEYCODE_LAST_CHANNEL -> goLastChannel()
            // Right is the player's other arrow. A held press repeats, so it walks back to the live edge,
            // and seekBy's own edge rule lands there rather than past it.
            KeyEvent.KEYCODE_DPAD_RIGHT -> seekBy(30)
            // Info has its own key, and OK is the way back to the guide.
            KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_BUTTON_Y ->
                // the info key on a live channel is the track list, the key the ruling names, the way it is the
                // file's own menu on a film. A channel that has not reported its renditions yet says so and
                // keeps the banner up, so the press is never a picture that answers nothing
                if (!openLiveTracks()) osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 6000
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_BUTTON_A,
            KeyEvent.KEYCODE_BUTTON_SELECT, KeyEvent.KEYCODE_GUIDE, KeyEvent.KEYCODE_TV_DATA_SERVICE ->
                // a held OK cuts the advert break that is on air: a pill cannot be pressed by a pointer that
                // does not exist, and the short press has to stay "open the guide" (64-skip S2)
                if (repeat == 0) openGuide() else if (canSkip) skipAds() else if (canNext) nextSong() else return false
            // remotes that carry a next key (a Fire TV one does not) skip the break or take the next track
            KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.KEYCODE_BUTTON_X, KeyEvent.KEYCODE_PROG_BLUE ->
                if (canSkip) skipAds() else if (canNext) nextSong() else return false
            // the info key on a live channel is the track menu, the way it is the file's on a film; a remote
            // that sends SETTINGS instead still gets the settings screen
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS ->
                if (LiveTracks.menuKey(code, live = true, open = false) == LiveTracks.MenuAction.Open) openLiveTracks() else openSettings()
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> togglePause()
            KeyEvent.KEYCODE_MEDIA_PLAY -> if (paused) togglePause()
            KeyEvent.KEYCODE_MEDIA_PAUSE -> if (!paused) togglePause()
            KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD, KeyEvent.KEYCODE_MEDIA_STEP_BACKWARD -> seekBy(-30)
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD, KeyEvent.KEYCODE_MEDIA_STEP_FORWARD -> seekBy(30)
            // a remote that has a stop key leaves the channel the way Back does; a Fire TV remote has none
            KeyEvent.KEYCODE_MEDIA_STOP -> stopAndShowGuide()
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B ->
                if (undoTrack()) true else if (TvNav.back(playingId != null || playingVod != null) == TvNav.Back.STOP) stopAndShowGuide() else return exitPrompt()
            else -> return false
        }
        return true
    }
    // ---- the library's keys ------------------------------------------------------
    private fun libraryKey(code: Int, repeat: Int): Boolean = when (libView) {
        LibView.GRID -> gridKey(code, repeat)
        LibView.DETAIL -> detailKey(code, repeat)
        LibView.SERIES -> seriesKey(code, repeat)
        LibView.RAILS -> railKey(code, repeat)
    }

    /** A screen of rails: Left/Right inside one shelf, Up/Down between them, Up from the first one to the hero. */
    private fun railKey(code: Int, repeat: Int): Boolean {
        val n = libRows.getOrNull(libCursor.row)?.items?.size ?: 0
        val hero = libHero() != null
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> libCursor = OdNav.step(libCursor, n, -1)
            KeyEvent.KEYCODE_DPAD_RIGHT -> libCursor = OdNav.step(libCursor, n, 1)
            KeyEvent.KEYCODE_DPAD_UP -> libCursor = OdNav.rail(libCursor, -1, libRows, hero)
            KeyEvent.KEYCODE_DPAD_DOWN -> libCursor = OdNav.rail(libCursor, 1, libRows, hero)
            KeyEvent.KEYCODE_MEDIA_REWIND -> openScreen(OdNav.screenStep(libScreen, -1))
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> openScreen(OdNav.screenStep(libScreen, 1))
            KeyEvent.KEYCODE_INFO -> seeAll()
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY -> if (repeat == 0) enter() else holdOnKept()
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> libBack()
            KeyEvent.KEYCODE_GUIDE -> leaveLibrary()
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            KeyEvent.KEYCODE_MEDIA_STOP -> if (playingVod != null) stopFilm() else return false
            else -> return false
        }
        return true
    }

    /**
     * A held OK on a kept film asks before it forgets it (`58-anod/b1`).
     *
     * A television with no phone beside it must still be able to free a film - Q2 refuses one bigger than the
     * room left, so a full device with no way to delete is a dead end - and one press that deletes is one
     * press too few. The second OK has to come within [ARM_MS]; anything else on the D-pad leaves it armed
     * and harmless, because it lapses on its own.
     */
    private fun holdOnKept() {
        val row = libRows.getOrNull(libCursor.row)?.items?.getOrNull(libCursor.tile) ?: return
        if (row.kind != KeptRail.KIND) return
        deleteArm = row.id to System.currentTimeMillis() + ARM_MS
        say("Press OK again to delete ${row.title}")
    }

    /** The grid: its chips sit above its tiles, and Up from the top line reaches them. */
    private fun gridKey(code: Int, repeat: Int): Boolean {
        if (libSearch) return padKey(code, repeat)
        val n = libItems.size
        if (libChipZone) {
            val chips = libChips()
            when (code) {
                KeyEvent.KEYCODE_DPAD_LEFT -> libChip = (libChip - 1).coerceIn(0, (chips.size - 1).coerceAtLeast(0))
                KeyEvent.KEYCODE_DPAD_RIGHT -> libChip = (libChip + 1).coerceIn(0, (chips.size - 1).coerceAtLeast(0))
                KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_UP -> libChipZone = false
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (repeat == 0) chips.getOrNull(libChip)?.let { applyLibChip(it) }
                KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> libChipZone = false
                KeyEvent.KEYCODE_GUIDE -> leaveLibrary()
                else -> return false
            }
            return true
        }
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> libCursor = OdNav.gridStep(libCursor, n, -1, 0)
            KeyEvent.KEYCODE_DPAD_RIGHT -> libCursor = OdNav.gridStep(libCursor, n, 1, 0)
            KeyEvent.KEYCODE_DPAD_DOWN -> libCursor = OdNav.gridStep(libCursor, n, 0, 1)
            KeyEvent.KEYCODE_DPAD_UP ->
                if (libCursor.tile < OdNav.COLS) { libChipZone = true; libChip = 0 } else libCursor = OdNav.gridStep(libCursor, n, 0, -1)
            KeyEvent.KEYCODE_MEDIA_REWIND -> openScreen(OdNav.screenStep(libScreen, -1))
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> openScreen(OdNav.screenStep(libScreen, 1))
            KeyEvent.KEYCODE_INFO -> seeAll()
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY ->
                if (repeat == 0) libItems.getOrNull(libCursor.tile)?.let { openTile(it) }
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> libBack()
            KeyEvent.KEYCODE_GUIDE -> leaveLibrary()
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            else -> return false
        }
        return true
    }


    /**
     * The search pad: the arrows walk its cells, OK takes the one under the cursor, and Back puts it away with
     * the grid as it was. Search is the cell that asks the server; a term changed and not asked for is not a
     * page that moved under the viewer.
     */
    private fun padKey(code: Int, repeat: Int): Boolean {
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> libPad = OdNav.padStep(libPad, -1, 0)
            KeyEvent.KEYCODE_DPAD_RIGHT -> libPad = OdNav.padStep(libPad, 1, 0)
            KeyEvent.KEYCODE_DPAD_UP -> libPad = OdNav.padStep(libPad, 0, -1)
            KeyEvent.KEYCODE_DPAD_DOWN -> libPad = OdNav.padStep(libPad, 0, 1)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY -> if (repeat == 0) padTake()
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> libSearch = false
            KeyEvent.KEYCODE_GUIDE -> leaveLibrary()
            else -> return false
        }
        return true
    }

    /** One cell pressed: a character, an edit, or the search that reads the grid again. */
    private fun padTake() {
        val key = OdNav.padRows.getOrNull(libPad.row)?.getOrNull(libPad.col) ?: return
        libTerm = OdNav.padPress(libTerm, key)
        if (key == "Search") {
            libSearch = false
            loadGrid(libScope, q = libTerm)
        }
    }

    /** The Search row opened: the pad starts on the term already in force. */
    fun openSearch() {
        libTerm = libQ
        libPad = SearchPad(0, 0)
        libSearch = true
    }

    /** One film or one episode: the actions the server agreed to, in a row. */
    private fun detailKey(code: Int, repeat: Int): Boolean {        val n = libActions.size
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_UP -> if (n > 0) libAction = (libAction - 1).coerceIn(0, n - 1)
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_DOWN -> if (n > 0) libAction = (libAction + 1).coerceIn(0, n - 1)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY -> if (repeat == 0) runDetailAction()
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> libBack()
            KeyEvent.KEYCODE_GUIDE -> leaveLibrary()
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            else -> return false
        }
        return true
    }

    /** One series: one flat list of episodes, in the order the page draws them. */
    private fun seriesKey(code: Int, repeat: Int): Boolean {
        val eps = libSeries?.let { OdNav.flatEpisodes(it) }.orEmpty()
        val last = (eps.size - 1).coerceAtLeast(0)
        when (code) {
            KeyEvent.KEYCODE_DPAD_UP -> if (eps.isNotEmpty()) libEp = (libEp - 1).coerceIn(0, last)
            KeyEvent.KEYCODE_DPAD_DOWN -> if (eps.isNotEmpty()) libEp = (libEp + 1).coerceIn(0, last)
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> libEp = (libEp - 5).coerceAtLeast(0)
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> libEp = (libEp + 5).coerceAtMost(last)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY -> if (repeat == 0) eps.getOrNull(libEp)?.let { openEpisode(it) }
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> libBack()
            KeyEvent.KEYCODE_GUIDE -> leaveLibrary()
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            else -> return false
        }
        return true
    }

    /** The sheet over the guide: Back puts it away, the arrows choose an action, OK takes it. */
    private fun sheetKey(code: Int, repeat: Int): Boolean {
        val s = sheet ?: return false
        val n = s.actions.size
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_UP -> if (n > 0) sheet = s.copy(sel = (s.sel - 1).coerceIn(0, n - 1))
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_DOWN -> if (n > 0) sheet = s.copy(sel = (s.sel + 1).coerceIn(0, n - 1))
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY -> if (repeat == 0) runSheetAction()
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> sheet = null
            else -> return false
        }
        return true
    }

    /**
     * A file filling the screen: the arrows scrub it, OK pauses it, Back and a stop key leave it. There is no
     * channel to surf and no live edge to return to - a file is its own source (`public/keymap.js` FILM).
     */
    private fun filmKey(code: Int, repeat: Int): Boolean {
        if (upNext != null) return cardKey(code, repeat)
        if (vodMenu) return trackKey(code, repeat)
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD -> seekBy(-30)
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD -> seekBy(30)
            // the rewind and fast-forward keys step the film's rate through the five the web transport offers;
            // a live channel never reaches this handler, so its own band is never touched (`LiveRules.SPEEDS`)
            KeyEvent.KEYCODE_MEDIA_REWIND -> stepSpeed(-1)
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> stepSpeed(1)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ->
                if (repeat == 0) { togglePause(); osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 4500 }
            KeyEvent.KEYCODE_MEDIA_PLAY -> if (paused) togglePause()
            KeyEvent.KEYCODE_MEDIA_PAUSE -> if (!paused) togglePause()
            // the info key is the file's own menu: what languages it carries, and Off for the subtitles
            KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_BUTTON_Y -> openTracks()
            KeyEvent.KEYCODE_GUIDE, KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B ->
                if (repeat == 0) { guideVisible = true; libRefreshAfterPlay() } // back to the page it was started from
            KeyEvent.KEYCODE_MEDIA_STOP -> stopFilm()
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            else -> return false
        }
        return true
    }

    /**
     * INFO on a film, or the CC chip under a thumb: the menu opens on the choice already in force, Off first on
     * the subtitle side. One entry for both surfaces, so a tap and a key open the same menu on the same state.
     */
    fun openTracks() {
        if (playingVod == null) {
            openLiveTracks()
            return
        }
        menuLive = false
        val t = vodTracks
        menuRows = LiveTracks.open(
            audio = t?.audio?.map { it.title to it.lang } ?: emptyList(),
            audioOn = vodSel.audio,
            subs = t?.subs?.map { it.title to it.lang } ?: emptyList(),
            subOn = vodSel.sub,
        )
        keep(menuRows)
        vodMenu = true
        osdUntil = Long.MAX_VALUE
    }

    /**
     * The info key on a live channel: the master's audio renditions and the subtitles it carries, as the same
     * two-column menu a film opens (`LiveTracks`). Nothing is asked of the server to draw it - Media3 read both
     * lists out of the playlist already playing - and a pick is a track override, so the picture never blinks.
     * True when the menu is up; a channel with nothing reported says so and leaves the banner to the caller.
     */
    fun openLiveTracks(): Boolean {
        if (playingId == null) {
            osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 6000
            return false
        }
        val (audio, audioOn) = liveTracks(C.TRACK_TYPE_AUDIO)
        if (audio.isEmpty()) {
            say("This channel hasn't reported its tracks yet")
            return false
        }
        menuLive = true
        val (subs, subOn) = liveTracks(C.TRACK_TYPE_TEXT)
        menuRows = LiveTracks.open(audio, audioOn, subs, subOn)
        keep(menuRows)
        vodMenu = true
        menuUndo = null
        osdUntil = Long.MAX_VALUE
        return true
    }

    /** One kind of rendition the playlist carries, and the one in force: the rows the menu draws. */
    private fun liveTracks(type: Int): Pair<List<Pair<String?, String?>>, Int?> {
        val groups = player.currentTracks.groups.filter { it.type == type }
        val rows = groups.map { g ->
            val f = if (g.mediaTrackGroup.length > 0) g.mediaTrackGroup.getFormat(0) else null
            (f?.label ?: f?.language) to f?.language
        }
        return rows to groups.indexOfFirst { it.isSelected }.takeIf { it >= 0 }
    }

    /** The menu put away with nothing taken, which is what Back and the phone's Close row both do. */
    fun closeTracks() {
        vodMenu = false
        osdUntil = if (paused) Long.MAX_VALUE else System.currentTimeMillis() + 4500
    }

    /**
     * The subtitle cell taken: Off at 0, then that track, and the file is asked again at the place it left with
     * the line drawn over the picture. A remote's cursor and a thumb's tap both land here.
     */
    fun pickSubtitle(cell: Int) {
        if (playingVod == null) return
        vodSel = vodSel.copy(sub = VodRules.subForCell(cell, vodTracks?.subs?.size ?: 0))
        vodMenu = false
        osdUntil = System.currentTimeMillis() + 4500
        applySubtitle()
    }

    /** The audio row taken: that stream, and the subtitle is left as it was. */
    fun pickAudio(index: Int) {
        if (playingVod == null) return
        val count = vodTracks?.audio?.size ?: 0
        if (count == 0) return
        vodSel = vodSel.copy(audio = index.coerceIn(0, count - 1))
        vodMenu = false
        osdUntil = System.currentTimeMillis() + 4500
        applyAudio()
    }

    /**
     * A subtitle cell taken on a live channel: Off clears the player's text choice and a track overrides it, so
     * the lines come from the master's own rendition. Nothing is posted - a subtitle is this viewing's, and the
     * server's burn-in is not the client's to change (unlike the audio language, which a series keeps).
     */
    fun pickLiveSub(cell: Int) {
        if (playingId == null || !menuLive) return
        val row = menuRows.subs.getOrNull(cell) ?: return
        vodMenu = false
        osdUntil = System.currentTimeMillis() + 4500
        LiveTracks.apply(LiveTracks.Choice.Sub(cell, row), liveSink)
        say(if (cell <= 0) "Subtitles Off" else "Subtitles ${row.label}")
    }

    /**
     * An audio row taken on a live channel: the rendition plays at once through a track override, and the
     * language goes to the server so the next episode sounds the same. The answer says whether a series keeps
     * it (`show`) or nothing was stored (`once`), and the banner offers the undo the route allows.
     */
    fun pickLiveAudio(index: Int) {
        if (playingId == null || !menuLive) return
        val row = menuRows.audio.getOrNull(index) ?: return
        val beforeIndex = menuRows.audio.indexOfFirst { it.on }.takeIf { it >= 0 }
        val before = beforeIndex?.let { menuRows.audio[it].lang }?.takeIf { it.isNotBlank() }
        vodMenu = false
        osdUntil = System.currentTimeMillis() + 4500
        LiveTracks.apply(LiveTracks.Choice.Audio(index, row), liveSink)
        val lang = LiveTracks.trackBody(row.lang)
        val channel = playingId ?: return
        val shown = row.copy(on = true)
        if (lang == null) {
            say("Audio ${shown.label}") // heard here, and nothing the server could store
            return
        }
        viewModelScope.launch {
            runCatching { api.track(channel, lang) }.onSuccess { ans ->
                say(LiveTracks.says(shown, ans.saved), 6000)
                offerUndo(TrackUndo(channel, ans.saved, before, beforeIndex))
            }.onFailure { say("Audio ${shown.label} - couldn't save the choice", 5000) }
        }
    }

    /**
     * The live audio pick's undo: the picture goes back to the row that was playing, and the server is told what
     * it was told before - the old language put back if a series stored it, or the first choice forgotten.
     */
    fun undoTrack(): Boolean {
        val u = menuUndo ?: return false
        menuUndo = null
        u.beforeIndex?.let { liveSink.chooseAudio(it) }
        viewModelScope.launch {
            runCatching {
                when (LiveTracks.undo(u.saved, u.before)) {
                    LiveTracks.Undo.Post -> api.track(u.channel, u.before!!)
                    LiveTracks.Undo.Delete -> api.forgetTrack(u.channel)
                    LiveTracks.Undo.None -> Unit
                }
            }
        }
        say(if (u.before != null) "Audio ${u.before} put back" else "Audio choice forgotten")
        return true
    }

    private fun offerUndo(u: TrackUndo) {
        menuUndo = u
        viewModelScope.launch { delay(6000); if (menuUndo === u) menuUndo = null }
    }

    /**
     * The end-of-episode card: Play now takes the next one, Cancel hides the card and keeps the stopped
     * picture. There is no countdown that starts it - a file is something the viewer asks for.
     */
    private fun cardKey(code: Int, repeat: Int): Boolean {
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_UP -> cardSel = 0
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_DOWN -> cardSel = 1
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY -> if (repeat == 0) takeCard()
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B -> upNext = null
            KeyEvent.KEYCODE_MEDIA_STOP -> stopFilm()
            else -> return false
        }
        return true
    }

    /** Play now (the next episode, with this one's voices, line and rate) or Cancel (the stopped picture). */
    private fun takeCard() = takeUpNext(cardSel == 0)

    /**
     * The card answered: Play starts the next episode in the same pane with this one's tracks and rate, Cancel
     * puts the card away and keeps the stopped picture. A remote's OK and a thumb's tap both land here.
     */
    fun takeUpNext(play: Boolean) {
        val next = upNext ?: return
        upNext = null
        if (!play) return
        playVod(next.id, 0.0, Episodes.name(next), carry = VodCarry(vodTracks, vodSel, vodSpeed))
    }

    /** One speed key: the film's rate steps and the banner says where it landed; a pause and a seek keep it. */
    fun stepSpeed(dir: Int) {
        if (playingVod == null) return
        setSpeed(LiveRules.speedStep(vodSpeed, dir))
    }

    /** The phone's one speed chip: forward through the five rates, and past 2x back to 0.5x. */
    fun cycleSpeed() {
        if (playingVod == null) return
        setSpeed(LiveRules.speedCycle(vodSpeed))
    }

    /**
     * Put the film at [rate]: the player's own rate, the choice a series' next episode carries, and the one
     * line the screen says. A pause, a seek and a source change all keep the rate this set.
     */
    private fun setSpeed(rate: Float) {
        vodSpeed = rate
        player.setPlaybackSpeed(rate)
        vodCarry = VodCarry(vodTracks, vodSel, rate)
        say("Speed " + LiveRules.speedLabel(rate))
        osdUntil = System.currentTimeMillis() + 2500
    }

    /**
     * The tracks menu: two columns and a cell each, Off first on the subtitle side. The key's meaning comes from
     * `LiveTracks.menuKey`, so a film and a channel cannot read one press two ways; Back closes it with nothing
     * taken, and OK takes the cell - the file's own streams, or the master's renditions.
     */
    private fun trackKey(code: Int, repeat: Int): Boolean {
        val action = LiveTracks.menuKey(code, menuLive, open = true)
        if (action == LiveTracks.MenuAction.Take && repeat != 0) return true // a held OK is one take
        return when (val m = LiveTracks.step(menuRows, action)) {
            LiveTracks.Move.Closed -> { closeTracks(); true }
            is LiveTracks.Move.Held -> { keep(m.rows); true }
            is LiveTracks.Move.Taken -> {
                keep(m.rows)
                when (val c = m.choice) {
                    is LiveTracks.Choice.Sub -> if (menuLive) pickLiveSub(c.cell) else pickSubtitle(c.cell)
                    is LiveTracks.Choice.Audio -> if (menuLive) pickLiveAudio(c.index) else pickAudio(c.index)
                }
                true
            }
        }
    }

    /** The menu's cursor, kept in the one value the screens draw. */
    private fun keep(rows: TrackRows) {
        menuRows = rows
    }

    /**
     * A tap on one row of the open menu: the same take a remote's OK makes, by column and row, so a row under a
     * thumb and a row under a cursor can never choose two different tracks.
     */
    fun tapMenu(col: Int, at: Int) {
        val rows = menuRows.copy(col = col, at = at)
        val c = LiveTracks.choice(rows) ?: return
        keep(rows)
        when (c) {
            is LiveTracks.Choice.Sub -> if (menuLive) pickLiveSub(c.cell) else pickSubtitle(c.cell)
            is LiveTracks.Choice.Audio -> if (menuLive) pickLiveAudio(c.index) else pickAudio(c.index)
        }
    }

    /**
     * The one place a Media3 track choice is made for a channel: the audio rendition a row names, or the text
     * rendition - and Off is the text type disabled, not an index. `LiveTracks.apply` decides what to ask for.
     */
    private inner class LiveSink : LiveAudioSink {
        private fun groups(type: Int) = player.currentTracks.groups.filter { it.type == type }

        override fun chooseAudio(index: Int) {
            val g = groups(C.TRACK_TYPE_AUDIO).getOrNull(index) ?: return
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, 0))
                .build()
        }

        override fun chooseSubtitle(index: Int?) {
            val b = player.trackSelectionParameters.buildUpon()
            player.trackSelectionParameters = if (index == null) {
                b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).clearOverridesOfType(C.TRACK_TYPE_TEXT).build()
            } else {
                val g = groups(C.TRACK_TYPE_TEXT).getOrNull(index) ?: return
                b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                    .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, 0))
                    .build()
            }
        }
    }

    private val liveSink: LiveAudioSink = LiveSink()

    /** OK on a rail, or on the hero's first button (which plays it rather than reading about it). */
    private fun enter() {
        if (libCursor.row == OdNav.HERO) {
            val hero = libHero()?.second ?: return
            if (libCursor.tile == 0) playVod(hero.id, hero.position ?: 0.0, hero.title) else openTile(hero)
            return
        }
        libRows.getOrNull(libCursor.row)?.items?.getOrNull(libCursor.tile)?.let { row ->
            if (row.kind == KeptRail.KIND) keptTile(row) else openTile(row)
        }
    }

    /**
     * OK on a kept film: it plays off this device, and a second OK after a held one deletes it.
     *
     * A film still arriving only says so, because its tile is on the shelf before its file is and there is
     * nothing on the device to play yet (`58-anod/b1`).
     */
    private fun keptTile(row: CatalogueRow) {
        val armed = deleteArm
        deleteArm = null
        if (armed != null && armed.first == row.id && armed.second > System.currentTimeMillis()) {
            removeDownload(row.id)
            say("Deleted ${row.title}")
            return
        }
        val d = KeptRail.play(downloads, row)
        if (d == null) { say("${row.title} is still arriving."); return }
        playDownload(d)
    }

    /** Say one thing and take it back, unless something newer has already taken its place. */
    private fun say(text: String, ms: Long = 2500) {
        toast = text
        viewModelScope.launch { delay(ms); if (toast == text) toast = null }
    }

    private fun runDetailAction() {
        val item = libDetail ?: return
        when (libActions.getOrNull(libAction) ?: return) {
            InfoAction.PLAY -> playVod(item.id, 0.0, item.title)
            InfoAction.RESUME -> playVod(item.id, InfoActions.resumeAt(libPlace, libVerdict), item.title)
            InfoAction.DOWNLOAD -> startDownload(item.id, item.title, libVerdict?.duration ?: 0.0)
            InfoAction.SERIES -> item.showId?.let { goToSeries(it) }
            InfoAction.WATCH, InfoAction.UNWATCH -> toggleWatchlist(item.id, item.title)
            InfoAction.GUIDE -> leaveLibrary()
        }
    }

    private fun runSheetAction() {
        val s = sheet ?: return
        takeSheetAction(s.sel)
    }

    /**
     * Take the sheet's action at [index]: the one a remote moved onto and pressed OK, or the chip a thumb
     * tapped. One path for both, so a control on a phone can never do what a key on the television would not.
     */
    fun takeSheetAction(index: Int) {
        val s = sheet ?: return
        when (s.actions.getOrNull(index) ?: return) {
            InfoAction.PLAY -> playVod(s.item, 0.0, s.title)
            InfoAction.RESUME -> playVod(s.item, InfoActions.resumeAt(s.place, s.verdict), s.title)
            InfoAction.DOWNLOAD -> startDownload(s.item, s.title, s.verdict?.duration ?: 0.0)
            InfoAction.SERIES -> s.detail?.showId?.let { goToSeries(it) }
            InfoAction.WATCH, InfoAction.UNWATCH -> toggleWatchlist(s.item, s.title)
            InfoAction.GUIDE -> Unit // a guide row's sheet has no way out to offer; the library's pages do
        }
    }

    /** Put the sheet away with nothing taken from it. */
    fun closeSheet() {
        sheet = null
    }

    // ---- the library's data ------------------------------------------------------
    /** The screen's hero, when it has one: the rail it came from and the title the billboard is built from. */
    fun libHero(): Pair<Rail, CatalogueRow>? = OdNav.heroOf(libRows)

    /** The tile under the cursor. The hero counts as one, because the cursor can stand on it. */
    fun libTile(): CatalogueRow? = if (libCursor.row == OdNav.HERO) libHero()?.second
        else libRows.getOrNull(libCursor.row)?.items?.getOrNull(libCursor.tile)

    /** The chips above the grid, in the order they are drawn and the order the cursor walks them. */
    fun libChips(): List<LibChip> = OdNav.chips(libScope, libSort, libFacets, libFilters, libQ)

    /**
     * Enter the library, or come back to the page it was left on: leaving keeps the screen and its cursor,
     * so coming back is not starting over (`public/app.js:241-247`).
     */
    fun openLibrary() {
        mode = Mode.ONDEMAND
        guideVisible = true
        sheet = null
        libError = null
        loadWatchlist()
        if (libView == LibView.RAILS) loadRails() else if (libView == LibView.GRID && libItems.isEmpty()) loadGrid()
    }

    /** The household's watchlist, asked again whenever a page that offers the button is drawn. */
    fun loadWatchlist() {
        if (api.base.isEmpty()) { watchSaved = emptySet(); return }
        viewModelScope.launch {
            val list = runCatching { api.watchlist(WatchRules.HOUSEHOLD) }.getOrNull() ?: return@launch
            watchSaved = list.items.map { it.id }.toSet()
        }
    }

    /**
     * Save one title, or forget it, then read the list again so the button says what the server now holds.
     *
     * The rail is the server's (`src/ondemand.js` folds a Watchlist rail into every library screen), so
     * nothing is added to a local list: the page is read again and the shelf appears or goes with it.
     */
    fun toggleWatchlist(id: Int, title: String) {
        if (id <= 0) return
        val save = id !in watchSaved
        viewModelScope.launch {
            val answer = runCatching {
                if (save) api.addToWatchlist(id, WatchRules.HOUSEHOLD) else api.removeFromWatchlist(id, WatchRules.HOUSEHOLD)
            }.getOrNull()
            if (answer == null) { say("Cannot update the watchlist"); return@launch }
            watchSaved = if (answer.watchlisted) watchSaved + id else watchSaved - id
            say((if (answer.watchlisted) "Saved " else "Removed ") + title)
            // the page's own actions follow the answer; the detail page is one list of chips over one item
            if (libDetail?.id == id) {
                libActions = InfoActions.libraryActions(detail, libVerdict, libPlace, kept = downloads.any { it.item == id }, watchlisted = answer.watchlisted)
                libAction = libAction.coerceIn(0, (libActions.size - 1).coerceAtLeast(0))
            }
            // the sheet over a library tile offers the same button; a guide row's sheet never did
            sheet?.takeIf { it.item == id && it.programme == null }?.let { s ->
                sheet = s.copy(actions = InfoActions.actions(s.detail, s.verdict, s.place, kept = downloads.any { it.item == id }, watchlisted = answer.watchlisted))
            }
            if (libView == LibView.RAILS) loadRails()
        }
    }

    /** Leave for the guide. Every page has already been walked by [libBack], so this is the last step out. */
    fun leaveLibrary() {
        mode = Mode.GUIDE
        guideVisible = true
        zone = Zone.GRID
        nowSec = serverClock.now()
        setSel(nav.atNow(sel.ch, nowSec), snapView = false)
    }

    /** One screen of the library: Home, the films or the series. */
    fun openScreen(id: String) {
        libScreen = if (id in OdNav.screens) id else "home"
        libView = LibView.RAILS
        libCursor = LibCursor(0, 0)
        libChipZone = false
        libChip = 0
        loadRails()
    }

    private fun goLastChannel() {
        val id = lastChannelId ?: return
        var i = channels.indexOfFirst { it.id == id }
        if (i < 0 && allChannels.any { it.id == id }) {
            applyFilter(ChannelFilter.forChannel(allChannels.first { it.id == id }))
            i = channels.indexOfFirst { it.id == id }
        }
        if (i >= 0) tune(i)
    }

    // ---- the library's pages -----------------------------------------------------
    /**
     * The list the rails screen draws: the films this device keeps, then the shelves the server composed.
     *
     * One place composes it, so a kept film that lands, a delete and a fresh page all leave the cursor on
     * something that is still there (`58-anod/b1`).
     */
    private fun syncRows() {
        libRows = listOfNotNull(KeptRail.rail(downloads, downloadArrived)) + serverRows
        if (libView == LibView.RAILS) libCursor = OdNav.clamp(libCursor, libRows, libHero() != null)
    }

    /** One screen of rails, plus the chips a grid behind it will draw (`GET /api/ondemand/rows`). */
    private fun loadRails() {
        if (api.base.isEmpty()) { syncRows(); return } // with the server off, what this device keeps is the library
        val ticket = ++libTicket
        libLoading = true
        libError = null
        viewModelScope.launch {
            val answer = runCatching { api.rows(libScreen, prefs.viewer) }
            if (ticket != libTicket) return@launch // a slower page must not land over a later one
            answer.onSuccess { page ->
                serverRows = page.rows
                syncRows()
                libFacets = page.facets
                libLoading = false
                heroPlot()
            }.onFailure {
                libLoading = false
                libError = Api.describe(it, api.base)
            }
        }
    }

    /** The grid behind a rail's See all, or the whole shelf when a chip changes the narrowing. */
    fun loadGrid(scope: RailScope = libScope, q: String = libQ) {
        if (api.base.isEmpty()) return
        val ticket = ++libTicket
        libScope = scope
        libQ = q.trim()
        libView = LibView.GRID
        libCursor = LibCursor(0, 0)
        libChipZone = false
        libLoading = true
        libError = null
        val term = libQ
        viewModelScope.launch {
            val answer = runCatching { api.ondemand(scope, 0, LIB_PAGE, term) }
            if (ticket != libTicket) return@launch
            answer.onSuccess { page ->
                libItems = page.items
                libFacets = page.facets
                libSort = scope.sort ?: page.sort.ifEmpty { "title" }
                libLoading = false
            }.onFailure {
                libLoading = false
                libError = Api.describe(it, api.base)
            }
        }
    }

    /** The hero's one line of plot: no rail carries a plot, so it comes from the item and is kept for the session. */
    private fun heroPlot() {
        val item = libHero()?.second
        if (item == null) { libHeroPlot = ""; return }
        val id = item.id
        heroPlots[id]?.let { libHeroPlot = it; return }
        libHeroPlot = ""
        if (api.base.isEmpty()) return
        viewModelScope.launch {
            val meta = runCatching { api.item(id) }.getOrNull() ?: return@launch
            heroPlots[id] = meta.plot
            if (libHero()?.second?.id == id) libHeroPlot = meta.plot // only while it still describes that title
        }
    }

    /** INFO on a rail: the whole shelf at its own scope, which is what the web calls See all. */
    fun seeAll() {
        if (libView == LibView.RAILS) {
            val rail = libRows.getOrNull(libCursor.row) ?: return
            when (rail.kind) {
                "movie" -> { openScreen("movies"); return }
                "series" -> { openScreen("tv"); return }
                "continue" -> return // a continue rail is all of itself, so there is nothing beyond it
                KeptRail.KIND -> return // and a shelf of this device's films has no server grid behind it
                else -> Unit
            }
            libFrom = LibView.RAILS
            loadGrid(rail.scope, q = "")
            return
        }
        libChipZone = true // in the grid, INFO opens the chips row
        libChip = 0
    }

    /** A tile: a series opens its own page, a film (or an episode row) its detail page. */
    fun openTile(row: CatalogueRow) {
        libFrom = when (libView) {
            LibView.SERIES -> LibView.SERIES
            LibView.RAILS -> LibView.RAILS
            else -> LibView.GRID
        }
        if (row.kind == "series") { openSeries(row.id); return }
        val id = row.id
        libLoading = true
        viewModelScope.launch {
            val detail = runCatching { api.item(id) }.getOrNull()
            val place = runCatching { api.place(prefs.viewer, id) }.getOrNull()
            val verdict = runCatching { api.verdict(id) }.getOrNull()
            libDetail = LibItem.of(row, detail)
            libPlace = place
            libVerdict = verdict
            libActions = InfoActions.libraryActions(detail, verdict, place, kept = downloads.any { it.item == id }, watchlisted = id in watchSaved)
            libAction = 0
            libView = LibView.DETAIL
            libLoading = false
            libError = null
        }
    }

    /** One series: its poster, its plot and its seasons, from `GET /api/shows/:id`. */
    fun openSeries(showId: Int) {
        if (showId <= 0 || api.base.isEmpty()) return
        libLoading = true
        viewModelScope.launch {
            val page = runCatching { api.series(showId) }.getOrNull()
            libLoading = false
            if (page == null) { libError = "Cannot open that series"; return@launch }
            libSeries = page
            libDetail = LibItem.of(page)
            libEp = 0
            libView = LibView.SERIES
            libError = null
        }
    }

    /** One episode of the series on screen: its own page, with the way back to its series. */
    fun openEpisode(ep: Episode) {
        val show = libSeries ?: return
        libFrom = LibView.SERIES
        libLoading = true
        viewModelScope.launch {
            val detail = runCatching { api.item(ep.id) }.getOrNull()
            val place = runCatching { api.place(prefs.viewer, ep.id) }.getOrNull()
            val verdict = runCatching { api.verdict(ep.id) }.getOrNull()
            libDetail = LibItem.of(ep, show, detail)
            libPlace = place
            libVerdict = verdict
            libActions = InfoActions.libraryActions(detail, verdict, place, kept = downloads.any { it.item == ep.id }, watchlisted = ep.id in watchSaved)
            libAction = 0
            libView = LibView.DETAIL
            libLoading = false
            libError = null
        }
    }

    /** Go to Series, and the On Demand door from the guide: the show's own page, over the library. */
    fun goToSeries(showId: Int) {
        mode = Mode.ONDEMAND
        guideVisible = true
        sheet = null
        openSeries(showId)
    }

    private fun guideKey(code: Int, repeat: Int): Boolean {
        // Back means one thing across the whole screen, whichever zone the focus is in: hide the guide over a
        // playing channel, step up to the chips from a row, and ask to exit from the chips.
        if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_ESCAPE || code == KeyEvent.KEYCODE_BUTTON_B) {
            return when (TvNav.guideBack(playingId != null, onChips = zone == Zone.TOOLBAR)) {
                TvNav.GuideBack.PICTURE -> {
                    guideVisible = false
                    true
                }
                // the top of the guide in one press, keeping the chip the guide is filtered by
                TvNav.GuideBack.CHIPS -> {
                    zone = Zone.TOOLBAR
                    toolbarIdx = visibleFilters.indexOf(filter).coerceAtLeast(0)
                    true
                }
                // nothing above the chips: this is the last way out, and it asks twice like the picture does
                TvNav.GuideBack.EXIT -> exitPrompt()
            }
        }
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
                } else {
                    // a held OK asks about the row under the cursor instead of tuning it (58-anod B1)
                    openSheet(sel.prog)
                }
            }
            KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_BUTTON_Y -> openSheet(sel.prog)
            KeyEvent.KEYCODE_GUIDE -> if (playingId != null) guideVisible = false
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            KeyEvent.KEYCODE_MEDIA_STOP -> if (playingId != null) stopAndShowGuide() else return false
            else -> return false
        }
        return true
    }

    /**
     * The station page's keys: left and right walk the boxes of the station under the cursor, up and down
     * walk the stations, a short OK tunes the station under the cursor and a held OK opens the card for the
     * half hour that holds the box (the guide grid's short/hold split), and Up from the first station returns
     * to the chips, which are the top of this page as they are of the grid.
     */
    private fun bandKey(code: Int, repeat: Int): Boolean {
        val chans = bandChannels()
        if (chans.isEmpty()) { zone = Zone.GRID; return false }
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> { bandCell = (bandCell - 1).coerceAtLeast(0); bandSelection() }
            KeyEvent.KEYCODE_DPAD_RIGHT -> { bandCell = (bandCell + 1).coerceAtMost((bandCells(chans[bandCh.coerceIn(0, chans.lastIndex)]).size - 1).coerceAtLeast(0)); bandSelection() }
            KeyEvent.KEYCODE_DPAD_DOWN -> if (bandCh < chans.lastIndex) { bandCh++; bandCell = 0; bandSelection() }
            KeyEvent.KEYCODE_DPAD_UP -> if (bandCh == 0) {
                zone = Zone.TOOLBAR
                toolbarIdx = visibleFilters.indexOf(filter).coerceAtLeast(0)
            } else { bandCh--; bandCell = 0; bandSelection() }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_MEDIA_PLAY -> when (StationPress.ok(repeat > 0, chans.size)) {
                // a station is a channel: the short press is the one the grid tunes with
                StationPress.Action.TUNE -> {
                    val id = chans[bandCh.coerceIn(0, chans.lastIndex)].id
                    val row = channels.indexOfFirst { it.id == id }
                    if (row < 0) return false
                    tune(row)
                }
                // the card describes the half hour's box, and it is a held key's answer as it is in the guide
                StationPress.Action.CARD -> openBandCell()
                StationPress.Action.NONE -> return false
            }
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE, KeyEvent.KEYCODE_BUTTON_B, KeyEvent.KEYCODE_GUIDE -> {
                zone = Zone.TOOLBAR
                toolbarIdx = visibleFilters.indexOf(filter).coerceAtLeast(0)
            }
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            else -> return false
        }
        return true
    }

    /** A cell's own programme, for the band's box: the one whose span holds the track's start. */
    fun bandProgramme(ch: Channel, cell: BandCell): Programme? =
        programmes[ch.id].orEmpty().firstOrNull { it.id == cell.program }

    /** Keys while the focus is on the filter chips, the library entry and the Settings button above the guide. */
    private fun toolbarKey(code: Int, repeat: Int): Boolean {
        val filters = visibleFilters
        when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> toolbarIdx = (toolbarIdx - 1).coerceAtLeast(0)
            KeyEvent.KEYCODE_DPAD_RIGHT -> toolbarIdx = (toolbarIdx + 1).coerceAtMost(filters.size + 1)
            KeyEvent.KEYCODE_DPAD_DOWN -> zone = if (musicPage) Zone.BAND else Zone.GRID
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (repeat == 0) when {
                toolbarIdx < filters.size -> applyFilter(filters[toolbarIdx])
                toolbarIdx == filters.size -> openLibrary()   // the last entry but one: the library
                else -> openSettings()
            }
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> openSettings()
            KeyEvent.KEYCODE_DPAD_UP -> {}
            else -> return false
        }
        return true
    }

    // ---- walking back, and playing what a page offers ---------------------------------
    /** Back, one page at a time: an episode to its series, a page to whatever opened it, the grid to the rails. */
    fun libBack() {
        val next = OdNav.back(libView, libFrom)
        if (next == null) { leaveLibrary(); return }
        if (next == LibView.SERIES && libSeries == null) { libView = LibView.RAILS; return }
        libView = next
        if (next == LibView.RAILS) {
            libCursor = OdNav.clamp(libCursor, libRows, libHero() != null)
            loadRails() // the shelf behind the page is read again, so a saved title is in it on the way back
        }
    }

    /** A chip: one order, the filters disclosure, a facet inside it, or the search row. A facet already on is turned off. */
    fun applyLibChip(chip: LibChip) {
        when (chip.kind) {
            "sort" -> loadGrid(libScope.copy(sort = chip.value.ifEmpty { "title" }))
            "filters" -> libFilters = !libFilters
            "search" -> openSearch()
            "type" -> loadGrid(RailScope(type = chip.value.ifEmpty { null }, sort = libSort))
            "genre" -> loadGrid(RailScope(type = libScope.type, sort = libSort, genre = chip.value.takeIf { it != libScope.genre }))
            "year" -> loadGrid(RailScope(type = libScope.type, sort = libSort, year = chip.value.takeIf { it != libScope.year }))
            else -> Unit
        }
    }

    /** A place was just written, so the shelf carrying it is read again: its resume bar moved. */
    private fun libRefreshAfterPlay() {
        if (mode != Mode.ONDEMAND) return
        when (libView) {
            LibView.RAILS -> loadRails()
            LibView.GRID -> loadGrid()
            else -> Unit
        }
    }

    /**
     * Play one file from the library.
     *
     * The server picks the rung (`GET /vod/:id/verdict`): `direct` is the file itself, so the player seeks
     * inside it and no encoder starts, while `remux`/`transcode` is a pipe that begins where it is asked and
     * counts from zero - which is why the offset is kept in [Vod.base]. A channel that was playing is left
     * with `/live/:id/stop` first, because that encoder belongs to it and nothing here needs it.
     *
     * The file's tracks are read in the same breath as the verdict, because the menu has to know before a
     * frame arrives whether a subtitle is drawn and which audio stream plays. `carry` is the previous
     * episode's choice: a series is watched in order, so the voice and the line should follow it.
     */
    fun playVod(item: Int, from: Double, title: String = "", carry: VodCarry? = null) {
        if (item <= 0 || api.base.isEmpty()) return
        viewModelScope.launch {
            val verdict = libVerdict?.takeIf { it.id == item } ?: runCatching { api.verdict(item) }.getOrNull()
            if (verdict == null) {
                toast = "Cannot play that: there is no file for it."
                return@launch
            }
            if (playingId != null) stopWatching()
            startJob?.cancel()
            sheet = null
            val at = from.coerceAtLeast(0.0)
            val pos = at.toInt()
            val name = title.ifEmpty { libDetail?.takeIf { it.id == item }?.title ?: "On demand" }
            val tracks = runCatching { api.tracks(item) }.getOrNull()
            // a series is watched in order: a file that sits in the series on screen opens on the choice the
            // previous episode played with (`public/app.js:odPlay`'s `carry`), matched by what the track is
            val carried = carry ?: vodCarry?.takeIf { c ->
                val s = libSeries
                c.tracks != null && s != null && OdNav.flatEpisodes(s).any { it.id == item }
            }
            val sel = when {
                carried?.tracks != null -> VodRules.carryTracks(carried.tracks, carried.sel, tracks)
                tracks != null -> TrackSel(tracks.defaults.audio, tracks.defaults.sub)
                else -> TrackSel()
            }
            playingVod = Vod(item, name, verdict.mode, VodRules.base(verdict.mode, pos), verdict.duration ?: 0.0)
            vodTracks = tracks
            vodSel = sel
            vodSpeed = carried?.speed ?: 1f
            // the series behind this file, so its end can name the one after it: the page on screen when there
            // is one, else the one `GET /api/shows/:id` answers for the item's own show
            val showId = libDetail?.takeIf { it.id == item }?.showId
            val series = libSeries?.takeIf { it.id == showId } ?: showId?.let { runCatching { api.series(it) }.getOrNull() }
            vodNext = Episodes.after(series, item)
            upNext = null
            nextUpFor = null
            vodCarry = VodCarry(tracks, sel, vodSpeed)
            vodMenu = false
            lastVodReport = at
            status = null
            paused = false
            behindSec = 0.0
            buffering = true
            retries = 0
            canSkip = false
            guideVisible = false
            osdUntil = System.currentTimeMillis() + 4500
            player.setMediaItem(vodItem(item, verdict.mode, pos, tracks, sel))
            if (at > 0 && VodRules.direct(verdict.mode)) player.seekTo((at * 1000).toLong())
            player.prepare()
            player.playWhenReady = true
            player.setPlaybackSpeed(vodSpeed) // a carried rate is the rate the file starts at
        }
    }

    /**
     * One file as the player opens it: the rung the verdict named, the audio stream the menu holds, and the
     * subtitle as a WebVTT track this client draws itself. A pipe is told `subs=off` so the server's own
     * burn-in cannot cover the chosen line (`src/vod.js:start`).
     */
    private fun vodItem(item: Int, mode: String, pos: Int, tracks: Tracks?, sel: TrackSel): MediaItem {
        val url = if (VodRules.direct(mode)) api.vodFileUrl(item) else
            api.base + VodRules.streamPath(item, pos, audio = sel.audio.takeIf { tracks?.audio?.isNotEmpty() == true }, noBurn = tracks != null)
        val b = MediaItem.Builder().setUri(url)
        val sub = sel.sub?.let { tracks?.subs?.getOrNull(it) }
        if (sub != null) {
            val path = VodRules.subtitlePath(sub, VodRules.base(mode, pos))
            b.setSubtitleConfigurations(
                listOf(
                    MediaItem.SubtitleConfiguration.Builder(Uri.parse(api.base + path))
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLabel(sub.title.ifBlank { "Subtitles" })
                        .apply { sub.lang.takeIf { it.isNotBlank() }?.let { setLanguage(it) } }
                        .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                        .build(),
                ),
            )
        }
        return b.build()
    }

    /** The menu was closed on a subtitle: the file is opened again at the place it left, with the chosen line. */
    private fun applySubtitle() {
        val v = playingVod ?: return
        val at = VodRules.position(v.base, player.currentPosition)
        vodCarry = VodCarry(vodTracks, vodSel, vodSpeed)
        playingVod = v.copy(base = at)
        val pos = at.toInt()
        player.setMediaItem(vodItem(v.item, v.mode, pos, vodTracks, vodSel))
        if (VodRules.direct(v.mode)) player.seekTo((at * 1000).toLong()) else player.seekTo(0)
        player.prepare()
        player.playWhenReady = true
        player.setPlaybackSpeed(vodSpeed) // a source change never resets the chosen rate (S5)
    }

    /**
     * The menu was closed on an audio stream. A pipe is asked again for that stream at the place it left; a
     * direct file is the player's own, so its audio is chosen through the track override rather than by
     * re-fetching the file (`public/app.js:odPickAudio`).
     */
    private fun applyAudio() {
        val v = playingVod ?: return
        vodCarry = VodCarry(vodTracks, vodSel, vodSpeed)
        if (!VodRules.direct(v.mode)) {
            val at = VodRules.position(v.base, player.currentPosition)
            playingVod = v.copy(base = at)
            player.setMediaItem(vodItem(v.item, v.mode, at.toInt(), vodTracks, vodSel))
            player.prepare()
            player.playWhenReady = true
            player.setPlaybackSpeed(vodSpeed)
            return
        }
        val group = player.currentTracks.groups.firstOrNull { it.type == C.TRACK_TYPE_AUDIO }
        if (group == null || vodSel.audio >= group.length) return
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, vodSel.audio))
            .build()
    }

    /** Where the file is, and how long it is, for the banner: the player's own clock plus the offset it started at. */
    fun vodNow(): Pair<Double, Double> {
        val v = playingVod ?: return 0.0 to 0.0
        val at = VodRules.position(v.base, player.currentPosition)
        val dur = if (v.duration > 0) v.duration else player.duration.takeIf { it != C.TIME_UNSET }?.div(1000.0) ?: 0.0
        return at to dur
    }

    /** Stop the file and drop its source; its place is written before the source goes. */
    fun stopVod() {
        val v = playingVod ?: return
        vodMenu = false
        menuUndo = null
        reportVod(v, VodRules.position(v.base, player.currentPosition))
        playingVod = null
        vodNext = null
        upNext = null
        nextUpFor = null
        vodResume = null
        player.stop()
        player.clearMediaItems()
        buffering = false
        paused = false
        behindSec = 0.0
        osdUntil = 0
    }

    /** The stop key on a film: the file goes, and the page that started it comes back. */
    private fun stopFilm() {
        stopVod()
        guideVisible = true
        libRefreshAfterPlay()
    }

    /** Write the place. A place belongs to a viewer and to a file, and the viewer is this install's own id. */
    private fun reportVod(v: Vod, position: Double) {
        lastVodReport = position
        store.remember(v.item, position) // a kept film resumes here with the server off (#261)
        if (api.base.isEmpty()) return
        val duration = if (v.duration > 0) v.duration else player.duration.takeIf { it != C.TIME_UNSET }?.div(1000.0) ?: 0.0
        val viewer = prefs.viewer
        viewModelScope.launch { runCatching { api.savePlace(viewer, v.item, position, duration.takeIf { it > 0 }) } }
    }

    // ---- what this device keeps (`58-anod/a6`) -----------------------------------
    /**
     * Keep one film on this device.
     *
     * The verdict is asked first for the same reason [playVod] asks it: a Signature title has no file to
     * fetch. The place is asked too, so a kept film can start where the viewer stopped - and both answers
     * have to come from the server while it is still here, which is the whole point of keeping one.
     */
    fun startDownload(item: Int, title: String, duration: Double = 0.0) {
        if (item <= 0 || api.base.isEmpty()) return
        if (downloads.any { it.item == item }) return
        viewModelScope.launch {
            val verdict = runCatching { api.verdict(item) }.getOrNull()
            if (verdict == null) {
                toast = "Cannot keep that: there is no file for it."
                return@launch
            }
            val place = runCatching { api.place(prefs.viewer, item) }.getOrNull()
            val length = verdict.duration ?: duration
            val at = VodRules.resumeAt(place?.position ?: 0.0, place?.duration ?: length)
            store.start(Download(item = item, title = title, duration = length, position = at), at)
        }
    }

    /** Forget one kept film: its row and the file it kept go together. */
    fun removeDownload(item: Int) {
        store.remove(item)
    }

    /** The list was opened: the index again, and a transfer a kill left half done is picked up. */
    fun openDownloads() {
        downloads = store.list()
        store.resumeUnfinished()
    }

    /** What [d] has on this device now: the transfer's own count while it runs, the file's own size after. */
    fun downloadBytes(d: Download): Long = downloadArrived[d.item] ?: d.bytes

    /** The room left where these films are kept, which is what a refusal is measured against (Q2). */
    fun downloadFree(): Long = store.free()

    /**
     * Play a kept film off this device.
     *
     * No verdict is asked and no URL is built: the file is here, so the server may be off, out of on-demand
     * sessions, or answering nothing at all - which is what keeping it was for. Everything after this is the
     * path a fetched film already takes ([playingVod], [stopVod] and the ten-second place), so one banner,
     * one transport and one Back rule serve a film the server sent and one it did not.
     */
    fun playDownload(d: Download) {
        val file = store.fileOf(d)
        if (file == null) {
            toast = "That film is not on this device any more."
            downloads = store.list()
            return
        }
        if (playingId != null) stopWatching()
        startJob?.cancel()
        sheet = null
        playingVod = Vod(d.item, d.title, "direct", 0.0, d.duration)
        lastVodReport = d.position
        status = null
        paused = false
        behindSec = 0.0
        buffering = true
        retries = 0
        canSkip = false
        guideVisible = false
        osdUntil = System.currentTimeMillis() + 4500
        player.setMediaItem(MediaItem.fromUri(Uri.fromFile(file)))
        if (d.position > 0) player.seekTo((d.position * 1000).toLong())
        player.prepare()
        player.playWhenReady = true
    }

    /**
     * Cut a music or radio rotation to its next track, for every viewer of the channel.
     *
     * The pill was drawn from `canNext` and the server re-reads the same conditions before it acts, so a
     * track that has ended in the meantime is a refusal with a sentence rather than a schedule rewritten for
     * nothing. The press is the same hop as a skipped break: the edge read at the press is where the next
     * track's run begins, and the tick takes the picture there once the window carries a cushion past it.
     */
    fun nextSong() {
        val id = playingId ?: return
        if (!canNext) return
        canNext = false
        val cut = player.duration.takeIf { it != C.TIME_UNSET && player.isCurrentMediaItemLive } ?: 0L
        viewModelScope.launch {
            val answer = runCatching { api.next(id) }.getOrNull()
            val said = NextSong.said(answer)
            toast = said
            delay(2500)
            if (toast == said) toast = null
            // a refusal cut nothing, so the picture is not hopped and the schedule is not read again
            if (answer?.ok == true) {
                skipResumeAtMs = cut // the tick hops once the window carries a cushion past the cut
                refresh(false)       // the channel's evening moved back with the cut
            }
        }
    }

    /** Cut the advert break that is on air. The server decides what may be cut, and cuts it for every viewer. */
    fun skipAds() {
        val id = playingId ?: return
        if (!canSkip) return
        canSkip = false
        // The edge at the press: the end of the last segment the cut run finished, which is where the next
        // run's PTS starts. Read before the request, because the hop is the tick's job and the answer may
        // take a moment.
        val cut = player.duration.takeIf { it != C.TIME_UNSET && player.isCurrentMediaItemLive } ?: 0L

        viewModelScope.launch {
            val answer = runCatching { api.skip(id) }.getOrNull()
            val said = when {
                answer == null -> "Couldn't skip the ads"
                answer.seconds >= 1 -> "Skipped ${answer.seconds.toInt()}s of ads"
                else -> "The break is over"
            }
            toast = said
            delay(2500)
            if (toast == said) toast = null
            if (answer != null) skipResumeAtMs = cut // the tick hops once the window carries a cushion past it
            if (answer != null) refresh(false) // the rest of the channel's evening moved back with the cut
            // the break after the one just cut is not the one this client was holding: ask again, now
            if (answer != null) askAiring(AiringPoll.Reason.AFTER_SKIP)
        }
    }

    /**
     * The sheet over the guide: what a held OK, or the info key, asks about `p`. A live or closedown row has no
     * item behind it - the sentinel `item: 0` - and `GET /api/items/0` answers 404, so nothing opens for one.
     */
    fun openSheet(p: Programme?) {
        val prog = p ?: return
        val id = GuideNav.detailId(prog) ?: return
        showSheet(prog, id) { null }
    }

    /**
     * The sheet over a library tile: the same sheet, asked about the thing a rail carries. A series opens its
     * own page instead - it has no file behind it for the sheet to offer - which is [openTile]'s rule too.
     */
    fun openSheet(row: CatalogueRow) {
        if (row.id <= 0) return
        if (row.kind == "series") { libFrom = libView; openSeries(row.id); return }
        showSheet(null, row.id) { detail -> LibItem.of(row, detail) }
    }

    /** The sheet over one episode of the series on screen: its place and its verdict, as a film's are. */
    fun openSheet(ep: Episode) {
        val show = libSeries ?: return
        if (ep.id <= 0) return
        showSheet(null, ep.id) { detail -> LibItem.of(ep, show, detail) }
    }

    /**
     * Ask about one item and draw the sheet: `GET /api/items/:id` for what it is, the viewer's stored place, and
     * `GET /vod/:id/verdict` for what may be done with it, folded into the action list by [InfoActions]. One path
     * for a guide row, a rail tile and an episode, so a control offered for one is offered for all three.
     */
    private fun showSheet(prog: Programme?, id: Int, page: (ItemDetail?) -> LibItem?) {
        val known = detail?.takeIf { it.id == id }
        sheet = Sheet(programme = prog, row = page(known))
        viewModelScope.launch {
            val meta = known ?: runCatching { api.item(id) }.getOrNull()
            val place = runCatching { api.place(prefs.viewer, id) }.getOrNull()
            val verdict = runCatching { api.verdict(id) }.getOrNull()
            if (sheet?.item != id) return@launch // the viewer moved on before the answer landed
            sheet = Sheet(
                programme = prog, detail = meta,
                actions = InfoActions.actions(meta, verdict, place, kept = downloads.any { it.item == id }, watchlisted = if (prog == null) id in watchSaved else null),
                refusal = InfoActions.refusal(meta, verdict), place = place, verdict = verdict, row = page(meta),
            )
        }
    }

    private fun openGuide() {
        guideVisible = true
        vodMenu = false // the menu belongs to the picture, and the guide is over it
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
        if (playingVod != null) {
            // a file's stop: its place is reported, the source dropped, and the guide is handed back
            stopVod()
            mode = Mode.GUIDE
            openGuide()
            return
        }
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
            if (idx < 0 && allChannels.any { it.number == n }) {
                applyFilter(ChannelFilter.forChannel(allChannels.first { it.number == n }))
                idx = channels.indexOfFirst { it.number == n }
            }
            if (idx >= 0) { setSel(nav.atNow(idx, nowSec), snapView = true); tune(idx, fullscreen = !guideVisible) }
            else osdUntil = 0
        }
    }

    override fun onCleared() {
        // The callback sits on the system's own service and would outlive this view model: drop it first.
        connectivity.unregisterNetworkCallback(networkCallback)
        store.close()
        if (playerRef.isInitialized()) player.release()
        super.onCleared()
    }

    companion object {
        /** The logcat tag: the tag alone is the line, and never the key or the address. */
        private const val TAG = "Videodyne/Airing"
        const val SPAN_MIN = 200.0 // minutes of guide visible at once
        const val PAGE = 8
        /** The page `/api/ondemand` answers unless a caller asks for another (`src/ondemand.js`). */
        const val LIB_PAGE = 200
        /** How long a held OK's delete stays armed: long enough to press again, short enough to forget. */
        const val ARM_MS = 2500L
    }
}
