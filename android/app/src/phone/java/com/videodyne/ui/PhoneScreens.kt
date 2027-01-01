package com.videodyne.ui

import android.view.LayoutInflater
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import com.videodyne.AppVm
import com.videodyne.Assignments
import com.videodyne.Channel
import com.videodyne.Clock
import com.videodyne.Episodes
import com.videodyne.InfoActions
import com.videodyne.LibView
import com.videodyne.LiveRules
import com.videodyne.Mode
import com.videodyne.MusicBand
import com.videodyne.Pairing
import com.videodyne.PhoneAppVm
import com.videodyne.PhoneInset
import com.videodyne.PhoneNav
import com.videodyne.Programme
import com.videodyne.R
import com.videodyne.Sheet
import com.videodyne.SkipPill
import com.videodyne.SkipPlacement
import com.videodyne.Themes
import com.videodyne.VodRules
import com.videodyne.WbtvTheme
import com.videodyne.themeById
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The Skip ads pill's node name for a UI test: one string, so a test never guesses a label. */
const val SKIP_TAG = "skip-ads-pill"

/*
 * The phone app.
 *
 * The TV client is built around a D-pad: a fixed 540 dp canvas, one focus ring and a key map. None of
 * that helps a thumb. What both apps genuinely share is data and playback, and both live in AppVm —
 * so this file is only layout and gestures: a player pane above a list, a guide you tap through, and
 * a settings page, all reachable from a bar at the bottom.
 *
 * Nothing here reads `vm.onKey`: on a phone the only key is Back, and Back is handled where it means
 * something (leave the full-screen player, close the sheet) — the rest is a tap.
 */

/** The five panes the bottom bar switches between. */
private enum class Tab(val label: String, val glyph: String) {
    NOW("On now", "▤"),
    GUIDE("Guide", "▦"),
    LIBRARY("Library", "▥"),
    DOWNLOADS("Downloads", "⤓"),
    SETTINGS("Settings", "⚙"),
}

@Composable
fun PhoneRoot(vm: PhoneAppVm) {
    val t = themeById(vm.themeId)
    // A window wider than it is tall is the one shape a 16:9 pane cannot promise: 16:9 of the full width
    // is taller than a landscape window, so the pane overran the bottom edge and drew the transport -
    // pause, stop, the seeks - below it, with the list and the bar squeezed behind. Landscape is
    // therefore the player at the size of the window, and the list, the guide and the settings are what
    // turning the phone back to portrait gives you.
    val cfg = LocalConfiguration.current
    val landscape = cfg.screenWidthDp > cfg.screenHeightDp
    MaterialTheme(colorScheme = darkColorScheme()) {
        var tab by remember { mutableStateOf(Tab.NOW) }
        var expanded by remember { mutableStateOf(false) }
        // a channel or a file, because they are not the same thing: a file carries no `playingId`, so the
        // pane, the full-screen rule and Back all have to know both or a film plays with nothing drawing it
        val playing = vm.playingId != null || vm.playingVod != null
        // full screen: a pane the viewer expanded, or any landscape window with something on it. It asks
        // for a playing channel as well, or a landscape window with nothing on would draw neither pane
        val full = playing && (expanded || landscape)
        // the view model opens settings by itself when no server has been configured yet
        LaunchedEffect(vm.showSettings) { if (vm.showSettings) tab = Tab.SETTINGS }
        // and closes it the other way round: a pairing that worked moves the user to what it was for,
        // instead of leaving them on Settings with a spent PIN and no word that anything happened
        LaunchedEffect(vm.justConnected) {
            if (vm.justConnected != null) { tab = Tab.NOW; vm.clearJustConnected() }
        }
        // The library is the view model's mode rather than a tab of its own: entering asks it for the screen,
        // and leaving hands the guide back - or `libRefreshAfterPlay` stays armed against a guide that is no
        // longer the library (`58-anod/a5`). The downloads tab reads the same store the sheet writes to, so
        // opening it is also the moment a transfer a kill left half done is picked up (`58-anod/a6`)
        LaunchedEffect(tab) {
            when (tab) {
                Tab.LIBRARY -> vm.openLibrary()
                Tab.DOWNLOADS -> vm.openDownloads()
                else -> if (vm.mode == Mode.ONDEMAND) vm.leaveLibrary()
            }
        }
        // and the other way round, so Go to Series inside a sheet opens the tab that draws the page it asked for
        LaunchedEffect(vm.mode) { if (vm.mode == Mode.ONDEMAND) tab = Tab.LIBRARY }

        // Back collapses a fullscreen player, then leaves the channel, then walks out of the library a page at
        // a time, then lets Android close the app
        val libPage = if (tab == Tab.LIBRARY) vm.libView else null
        val back = PhoneNav.back(
            playing = playing, expanded = expanded, landscape = landscape,
            page = libPage, downloads = tab == Tab.DOWNLOADS,
        )
        BackHandler(enabled = back != PhoneNav.Back.NONE) {
            // either way the list is where the viewer lands: a landscape window shows it again once the
            // channel or the file is gone, and a portrait pane comes back at its own size
            expanded = false
            when (back) {
                // one call for both: `stopWatching` leaves a channel with `/live/:id/stop` and a file with its
                // place written, which is the difference `Vod.kt` exists for
                PhoneNav.Back.STOP -> vm.stopWatching()
                PhoneNav.Back.PAGE -> vm.libBack()
                PhoneNav.Back.TAB -> tab = Tab.NOW
                else -> Unit
            }
        }

        Box(Modifier.fillMaxSize().background(t.bg)) {
            Column(Modifier.fillMaxSize()) {
                if (playing) {
                    PlayerPane(
                        vm, t, full = full, landscape = landscape,
                        onExpand = { expanded = !expanded },
                        // a stop from fullscreen leaves nothing on screen, so the list comes back with it
                        onStop = { expanded = false; vm.stopWatching() },
                        modifier = if (full) Modifier.weight(1f) else Modifier.fillMaxWidth().aspectRatio(16f / 9f),
                    )
                }
                if (!full) {
                    when (tab) {
                        Tab.NOW -> NowList(vm, t, Modifier.weight(1f), onTune = { i -> tune(vm, i) }, onInfo = { vm.openSheet(it) })
                        Tab.GUIDE -> GuideList(vm, t, Modifier.weight(1f), onTune = { i -> tune(vm, i) }, onInfo = { vm.openSheet(it) })
                        // one screen of rails, or the series a tile opened: the page the view model is on,
                        // which is the whole of this tab's state
                        Tab.LIBRARY -> if (vm.libView == LibView.SERIES) LibrarySeries(vm, t, Modifier.weight(1f))
                            else LibraryRails(vm, t, Modifier.weight(1f))
                        // what this device keeps: a list the store answers with no server asked for anything
                        Tab.DOWNLOADS -> DownloadsList(vm, t, Modifier.weight(1f))
                        Tab.SETTINGS -> PhoneSettings(vm, t, Modifier.weight(1f))
                    }
                    BottomBar(tab, t) { tab = it }
                }
            }
            // the sheet is the view model's, so a held row on the phone and a held OK on the television ask
            // the same question of the same state (`58-anod/a4`)
            vm.sheet?.let { s -> ItemSheet(vm, t, s) }
            // what the view model just said - a title saved or removed, a rate stepped, a track cut - as one
            // line over the screen: a tap gets the answer a key on the television gets, in the same words.
            vm.toast?.let { said ->
                val undo = vm.menuUndo != null
                Text(
                    if (undo) "$said  ·  Tap to undo" else said,
                    color = t.selTxt, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.align(Alignment.TopCenter).padding(top = 56.dp)
                        .clip(RoundedCornerShape(8.dp)).background(t.sel.copy(alpha = .92f))
                        .then(if (undo) Modifier.clickable { vm.undoTrack() } else Modifier)
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }
    }
}

/** Tuning always means "watch it here" — never the TV app's fullscreen-the-guide behaviour. */
private fun tune(vm: AppVm, index: Int) {
    val ch = vm.channels.getOrNull(index) ?: return
    vm.selectForDetail(index, vm.currentProgramme(ch))
    vm.tune(index, fullscreen = false)
}

@Composable
private fun BottomBar(tab: Tab, t: WbtvTheme, onTab: (Tab) -> Unit) {
    // The window is edge to edge (phone/MainActivity: `setDecorFitsSystemWindows(window, false)`), so the
    // navigation bar or the gesture pill is drawn over whatever reaches the bottom. The background goes
    // under it - that is what edge to edge is for - and the labels move up clear of it.
    Row(
        Modifier.fillMaxWidth().background(t.panel).navigationBarsPadding().padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (each in Tab.entries) {
            val on = each == tab
            // the tabs share the width and their labels are one line each, so five of them on a 320 dp phone
            // still do not push the bar wider than the window
            Column(
                Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).clickable { onTab(each) }.padding(vertical = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(each.glyph, color = if (on) t.sel else t.dim, fontSize = 17.sp)
                Text(
                    each.label, color = if (on) t.sel else t.dim, fontSize = 11.sp, maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
                )
            }
        }
    }
}

// ------------------------------------------------------------------ the player

@Composable
private fun PlayerPane(vm: AppVm, t: WbtvTheme, full: Boolean, landscape: Boolean, onExpand: () -> Unit, onStop: () -> Unit, modifier: Modifier) {
    var controls by remember { mutableStateOf(true) }
    // The pane's own bounds, read so the Skip ads pill can be placed inside the picture rather than against
    // the window: in portrait this pane is the top 16:9 box and the guide is below it (`SkipPlacement`).
    var paneSize by remember { mutableStateOf(androidx.compose.ui.unit.IntSize.Zero) }
    val navBottomPx = with(LocalDensity.current) { WindowInsets.navigationBars.getBottom(this) }
    // a channel step restarts the fade even when the transport was already up, so the number and
    // the name stay readable for the usual four seconds on the channel a swipe landed on
    var swipe by remember { mutableIntStateOf(0) }
    // the transport fades out while something plays; it stays put while paused or tuning, because
    // that is when the viewer is looking for it. `buffering` is on the key list and in the guard: a
    // channel still tuning is the state the viewer is in when they reach for the bar (2026-12-30).
    LaunchedEffect(controls, vm.paused, vm.buffering, swipe) {
        if (controls && !vm.paused && !vm.buffering) { delay(4000); controls = false }
    }
    val swipeThreshold = with(LocalDensity.current) { 48.dp.toPx() }
    // The pane is a window drawn edge to edge, so the status bar and a display cutout draw over the top of the
    // picture: the pills sit below both, and only a cutout beside the picture moves them in from the end edge
    // (PhoneInset, and the test that holds it). A window with neither leaves the 12 dp the pane always used.
    val density = LocalDensity.current
    val layout = LocalLayoutDirection.current
    val pillTop = with(density) {
        PhoneInset.top(
            WindowInsets.statusBars.getTop(this),
            WindowInsets.displayCutout.getTop(this),
            12.dp.roundToPx(),
        ).toDp()
    }
    val pillEnd = with(density) {
        // the end edge is the right one except in a right-to-left layout, where a cutout sits on the left
        val cut = WindowInsets.displayCutout
        val beside = if (layout == androidx.compose.ui.unit.LayoutDirection.Rtl) cut.getLeft(this, layout) else cut.getRight(this, layout)
        PhoneInset.end(beside, 12.dp.roundToPx()).toDp()
    }
    // armed only in fullscreen: a drag on the windowed pane is a tap or a scroll, not a channel step
    val swipeModifier = if (full) Modifier.pointerInput(full) {
        var travel = 0f
        detectVerticalDragGestures(
            onDragStart = { travel = 0f },
            onVerticalDrag = { change, dragAmount ->
                change.consume()
                travel += dragAmount
            },
            onDragEnd = {
                val flip = PhoneNav.flip(travel, swipeThreshold)
                travel = 0f
                // a file has no channel neighbour to step to
                if (flip != PhoneNav.Flip.NONE && vm.playingVod == null) {
                    val index = vm.channels.indexOfFirst { it.id == vm.playingId }
                    val delta = if (flip == PhoneNav.Flip.NEXT) 1 else -1
                    tune(vm, PhoneNav.step(index, vm.channels.size, delta))
                    controls = true
                    swipe += 1
                }
            },
            onDragCancel = { travel = 0f },
        )
    } else Modifier
    Box(modifier.background(Color.Black).onSizeChanged { paneSize = it }) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                (LayoutInflater.from(ctx).inflate(R.layout.wbtv_player_view, null) as PlayerView).also { it.player = vm.player }
            },
            update = { it.player = vm.player },
        )
        // a tap anywhere shows or hides the transport — no ripple over the picture
        Box(
            Modifier.fillMaxSize().then(swipeModifier).clickable(
                interactionSource = remember { MutableInteractionSource() }, indication = null,
            ) { controls = !controls },
        )
        if (vm.buffering) {
            Text(
                "Tuning…", color = Color.White, fontSize = 14.sp,
                modifier = Modifier.align(Alignment.Center).background(Color(0x99000000), RoundedCornerShape(8.dp))
                    .padding(horizontal = 14.dp, vertical = 6.dp),
            )
        }
        // the file's or the channel's subtitles and audio, over the picture: a tap takes a row, Close puts it away
        if (vm.vodMenu && (vm.playingVod != null || vm.playingId != null)) TracksMenu(vm, t)
        // the end of an episode: the one after it, and the two answers. Nothing plays by itself
        if (vm.playingVod != null && vm.upNext != null) UpNextCard(vm, t)
        // The Skip ads pill is drawn at the end of this Box, after the transport, in its own row at the top: it
        // is the one control a viewer reaches for while an advert plays, and the transport's panel must never
        // paint over it (a phone in landscape full screen hides the transport most of the time and that is the
        // state the owner was in). Nothing but the server's answer puts it up - see `SkipPill.state`, which
        // also keeps it, dimmed, over the last seconds of an advert the schedule has already closed.
        if (controls) {
            val film = vm.playingVod
            val ch = vm.allChannels.firstOrNull { it.id == vm.playingId }
            val behind = vm.behindSec > 20
            Column(
                Modifier.align(Alignment.BottomStart).fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xD9000000))))
                    // full screen is the one state where this row reaches the bottom of the display, so it is
                    // the one state that has the navigation bar to clear (see BottomBar)
                    .then(if (full) Modifier.navigationBarsPadding() else Modifier)
                    .padding(start = 12.dp, end = 12.dp, top = 24.dp, bottom = 8.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (film != null) {
                        // a file is not a channel: its own title, and no number above it
                        Text(
                            film.title, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold,
                            maxLines = 1, overflow = TextOverflow.Ellipsis,
                        )
                    } else {
                        Text(ch?.number?.toString() ?: "", color = t.sel, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.width(8.dp))
                        Text(ch?.name ?: "", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Spacer(Modifier.weight(1f))
                    if (vm.paused || behind) {
                        Glyph(if (vm.paused) "⏸ PAUSED" else "⏪ ${behindBy(vm)}", t, on = true) { vm.goLive() }
                    }
                }
                if (film != null) {
                    // the player's own clock is not Compose state, so the bar is read once a second
                    val tick by produceState(0L) { while (true) { delay(1000); value += 1 } }
                    val (at, dur) = remember(tick) { vm.vodNow() }
                    val frac = VodRules.fraction(at, dur).toFloat()
                    Box(Modifier.fillMaxWidth().padding(vertical = 4.dp).height(3.dp).clip(RoundedCornerShape(50)).background(t.dim.copy(alpha = .4f))) {
                        Box(Modifier.fillMaxWidth(frac).fillMaxSize().background(t.accent))
                    }
                    Text(VodRules.clock(at) + " / " + VodRules.clock(dur), color = t.dim, fontSize = 10.sp)
                } else {
                    val cur = vm.currentProgramme(ch)
                    // a music or radio channel is half an hour of tracks: the pane names the song on air and the
                    // one after it, with the art the track's item carries. The picture behind it is the
                    // server's own encoded station, so nothing here paints over that
                    val rotation = ch != null && (MusicBand.medium(ch) == "music" || MusicBand.medium(ch) == "radio")
                    val on = if (rotation && cur != null) MusicBand.current(cur, vm.nowSec) else null
                    val after = if (rotation && cur != null) MusicBand.next(cur, vm.nowSec) else null
                    if (cur != null) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (on != null && on.item > 0) {
                                AsyncImage(
                                    model = remember(vm.api, on.item) { vm.artRequest(on.item) }, contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.padding(end = 8.dp).size(width = 40.dp, height = 40.dp)
                                        .clip(RoundedCornerShape(4.dp)).background(Color.Black),
                                )
                            }
                            Column(Modifier.weight(1f)) {
                                Text(
                                    on?.title ?: cur.title, color = Color.White, fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                )
                                if (after != null) {
                                    Text(
                                        "Next: ${after.title}", color = t.dim, fontSize = 10.sp,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                        val start = on?.start ?: cur.start
                        val end = on?.end ?: cur.end
                        val frac = ((vm.nowSec - start) / (end - start).coerceAtLeast(1.0)).coerceIn(0.0, 1.0).toFloat()
                        Box(Modifier.fillMaxWidth().padding(vertical = 4.dp).height(3.dp).clip(RoundedCornerShape(50)).background(t.dim.copy(alpha = .4f))) {
                            Box(Modifier.fillMaxWidth(frac).fillMaxSize().background(t.accent))
                        }
                        Text(Clock.range(start, end), color = t.dim, fontSize = 10.sp)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Glyph("⏪ 30", t) { vm.seekBy(-30) }
                    Glyph(if (vm.paused) "▶  Play" else "⏸  Pause", t, on = vm.paused) { vm.togglePause() }
                    Glyph("⏹", t) { onStop() }
                    Glyph("⏩ 30", t) { vm.seekBy(30) }
                    // the file's own subtitles and audio, on the chip the web's transport calls CC: Off, each
                    // subtitle the server can serve, each audio stream the probe found (`GET /vod/:id/tracks`),
                    // and on a channel the renditions its master lists - one list either way
                    if (film != null || vm.playingId != null) {
                        Glyph("CC", t, on = vm.vodMenu || (film != null && vm.vodSel.sub != null)) { vm.openTracks() }
                    }
                    // the rate it is playing at, beside the clock and the transport: one press steps the five,
                    // and the chip says where it landed so a film at 1.25x is never a mystery
                    if (film != null) Glyph(LiveRules.speedLabel(vm.vodSpeed), t, on = vm.vodSpeed != 1f) { vm.cycleSpeed() }
                    Spacer(Modifier.weight(1f))
                    // a landscape window is the whole screen already, so there is no other size to offer
                    if (!landscape) Glyph(if (full) "⤡" else "⤢", t) { onExpand() }
                }
            }
        }
        // the skip pills last, so no panel the transport draws can sit on top of them, and in one row that
        // never moves: a break pill and a rotation's next track share it, and neither is ever under the other
        val pill = vm.skipPill
        if (SkipPill.visible(pill) || vm.canNext) {
            // Where it goes is arithmetic (`SkipPlacement`): portrait puts the pill inside the picture pane,
            // because below the pane is the guide and above it is the status bar and the cutout; landscape
            // full screen puts it at the bottom-right of the safe area, above the navigation bar. The pane's
            // own bounds come from `onSizeChanged`, so a short pane moves the pill up with it.
            val safe = with(density) { SkipPlacement.Insets(top = pillTop.roundToPx(), bottom = navBottomPx, end = pillEnd.roundToPx()) }
            val here = with(density) {
                val win = SkipPlacement.Rect(0f, 0f, paneSize.width.toDp().value, paneSize.height.toDp().value)
                SkipPlacement.rect(portrait = !landscape, pane = win, window = win, insets = safe)
            }
            Row(
                modifier = Modifier.align(Alignment.TopStart).offset(x = here.left.dp, y = here.top.dp)
                    .heightIn(min = SkipPill.HEIGHT_DP.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (SkipPill.visible(pill)) {
                    val live = pill == SkipPill.State.ENABLED
                    val said = remember { mutableStateOf<String?>(null) }
                    val note by said
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            if (live) "⏭  ${SkipPill.label(pill)}" else SkipPill.label(pill),
                            color = if (live) t.selTxt else t.selTxt.copy(alpha = .7f),
                            fontSize = 15.sp, fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .testTag(SKIP_TAG)
                                .heightIn(min = SkipPill.HEIGHT_DP.dp)
                                .clip(RoundedCornerShape(50))
                                .background(t.sel.copy(alpha = if (live) .86f else .45f))
                                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                                    // a press on the dimmed pill cannot cut anything: the server already closed
                                    // the break (`src/skip.js` answers 409), so it is not sent, and the press
                                    // says why instead of reading as a dead button
                                    if (live) vm.skipAds() else said.value = SkipPill.ENDING_PRESS
                                }
                                .padding(horizontal = 16.dp, vertical = 12.dp),
                        )
                        if (note != null) {
                            Text(note!!, color = t.dim, fontSize = 11.sp, modifier = Modifier.padding(top = 2.dp, end = 6.dp))
                        }
                    }
                }
                // a rotation's next track: the same server answer the television draws, a tap cutting the
                // channel to its next track for every viewer
                if (vm.canNext) {
                    Text(
                        "⏭  Next song", color = t.selTxt, fontSize = 15.sp, fontWeight = FontWeight.Bold,
                        modifier = Modifier.heightIn(min = SkipPill.HEIGHT_DP.dp).clip(RoundedCornerShape(50))
                            .background(t.accent.copy(alpha = .86f))
                            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { vm.nextSong() }
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                    )
                }
            }
        }
    }
}

private fun behindBy(vm: AppVm): String {
    val s = vm.behindSec.toInt()
    return "%d:%02d".format(s / 60, s % 60)
}

/**
 * **Subtitles and audio**, under a thumb, for a film and for a channel.
 *
 * The same list the television's menu draws and the same `LiveTracks.TrackRows` behind both: **Off** first,
 * then every subtitle the source carries and every audio stream, with the one in force marked. A row is the
 * choice - `tapMenu` takes the track a remote's OK would - and **Close** puts the menu away with nothing taken.
 */
@Composable
private fun TracksMenu(vm: AppVm, t: WbtvTheme) {
    val rows = vm.menuRows
    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.Bottom,
    ) {
        Column(
            Modifier.fillMaxWidth().heightIn(max = 300.dp).clip(RoundedCornerShape(10.dp))
                .background(t.panel.copy(alpha = .97f)).verticalScroll(rememberScrollState())
                .padding(vertical = 6.dp),
        ) {
            MenuRow("Subtitles", t, header = true)
            rows.subs.forEachIndexed { i, s -> MenuRow(s.label, t, on = rows.col == 0 && rows.at == i) { vm.tapMenu(0, i) } }
            MenuRow("Audio", t, header = true)
            if (rows.audio.isEmpty()) MenuRow("No audio streams are listed", t)
            rows.audio.forEachIndexed { i, a -> MenuRow(a.label, t, on = rows.col == 1 && rows.at == i) { vm.tapMenu(1, i) } }
            MenuRow("Close", t) { vm.closeTracks() }
        }
    }
}

/**
 * One line of the tracks menu: a heading, a choice, or the row that puts it away. */
@Composable
private fun MenuRow(text: String, t: WbtvTheme, on: Boolean = false, header: Boolean = false, onClick: (() -> Unit)? = null) {
    Text(
        text,
        color = when { header -> t.accent; on -> t.selTxt; else -> t.txt },
        fontSize = if (header) 11.sp else 13.sp,
        fontWeight = if (header || on) FontWeight.Bold else FontWeight.Normal,
        modifier = Modifier.fillMaxWidth()
            .then(if (on) Modifier.background(t.sel) else Modifier)
            .then(if (onClick != null) Modifier.clickable { onClick() } else Modifier)
            .padding(horizontal = 14.dp, vertical = 8.dp),
    )
}

/**
 * The card an episode draws when it ends: the one after it, with **Play now** and **Cancel**.
 *
 * It stands over the stopped picture and nothing starts by itself - a file is something the viewer asks for -
 * so the card can wait as long as the room is empty. Play starts the next episode in the same pane with this
 * one's voices, subtitle and rate; Cancel keeps the stopped picture (`AppVm.takeUpNext`).
 */
@Composable
private fun UpNextCard(vm: AppVm, t: WbtvTheme) {
    val next = vm.upNext ?: return
    Column(
        Modifier.fillMaxSize().padding(20.dp),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(t.panel.copy(alpha = .97f))
                .padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("Up next", color = t.accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            Text(
                Episodes.name(next), color = t.txt, fontSize = 16.sp, fontWeight = FontWeight.Bold,
                maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp),
            )
            Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Play now", color = t.selTxt, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(50)).background(t.sel)
                        .clickable { vm.takeUpNext(true) }.padding(horizontal = 16.dp, vertical = 8.dp),
                )
                Text(
                    "Cancel", color = t.txt, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(50)).background(t.cell)
                        .clickable { vm.takeUpNext(false) }.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }
    }
}

/** A transport control made of text: the icon sets are not a dependency here, on purpose. */
@Composable
private fun Glyph(text: String, t: WbtvTheme, on: Boolean = false, onClick: () -> Unit) {
    Text(
        text,
        color = if (on) t.sel else Color.White,
        fontSize = 13.sp,
        fontWeight = FontWeight.Bold,
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { onClick() }
            .background(Color(0x66FFFFFF), RoundedCornerShape(8.dp))
            .padding(horizontal = 10.dp, vertical = 6.dp),
    )
}

// ------------------------------------------------------------------ what is on now

@Composable
private fun ChipRow(vm: AppVm, t: WbtvTheme) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        for (f in vm.visibleFilters) {
            val on = vm.filter == f
            Text(
                "${f.label}  ${vm.allChannels.count(f.test)}",
                color = if (on) t.selTxt else t.dim,
                fontSize = 12.sp,
                fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(if (on) t.sel else t.cell)
                    .clickable { vm.applyFilter(f) }.padding(horizontal = 12.dp, vertical = 6.dp),
            )
        }
    }
}

@Composable
private fun NowList(vm: AppVm, t: WbtvTheme, modifier: Modifier, onTune: (Int) -> Unit, onInfo: (Programme) -> Unit) {
    if (vm.allChannels.isEmpty()) { EmptyState(vm, t, modifier); return }
    LazyColumn(modifier.fillMaxWidth()) {
        item { ChipRow(vm, t) }
        itemsIndexed(vm.channels, key = { _, c -> c.id }) { i, ch -> ChannelCard(vm, t, ch, i, onTune, onInfo) }
        item { Spacer(Modifier.height(20.dp)) }
    }
}

@Composable
// `combinedClickable` is still an experimental foundation API on this Compose BOM, so the opt-in is named
// here rather than in a file header: two composables use it, and both are gestures on a row.
@OptIn(ExperimentalFoundationApi::class)
private fun ChannelCard(vm: AppVm, t: WbtvTheme, ch: Channel, index: Int, onTune: (Int) -> Unit, onInfo: (Programme) -> Unit) {
    val playing = vm.playingId == ch.id
    val cur = vm.currentProgramme(ch)
    val next = vm.nextProgramme(ch)
    Row(
        // a tap watches the channel, a held card asks what is on it - the same split the TV makes between a
        // short OK and a held one (`58-anod/a4`). Between programmes there is nothing to ask about.
        Modifier.fillMaxWidth()
            .combinedClickable(onClick = { onTune(index) }, onLongClick = { cur?.let(onInfo) })
            .background(if (playing) t.cell2 else t.cell).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "${ch.number ?: ""}", color = if (playing) t.accent else t.dim, fontSize = 17.sp,
            fontWeight = FontWeight.Bold, modifier = Modifier.width(50.dp),
        )
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(ch.name, color = t.txt, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (playing) Text("   ▶  now", color = t.accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
            Text(
                cur?.title ?: "Adverts and announcements", color = t.txt, fontSize = 13.sp,
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            if (cur != null) {
                val frac = ((vm.nowSec - cur.start) / (cur.end - cur.start).coerceAtLeast(1.0)).coerceIn(0.0, 1.0).toFloat()
                val left = kotlin.math.ceil((cur.end - vm.nowSec) / 60).toInt().coerceAtLeast(1)
                Box(
                    Modifier.fillMaxWidth().padding(top = 5.dp).height(3.dp).clip(RoundedCornerShape(50))
                        .background(t.dim.copy(alpha = .35f)),
                ) { Box(Modifier.fillMaxWidth(frac).fillMaxSize().background(t.accent)) }
                Text(
                    "${Clock.range(cur.start, cur.end)}  ·  $left min left",
                    color = t.dim, fontSize = 11.sp, modifier = Modifier.padding(top = 3.dp),
                )
            } else if (next != null) {
                    Text("Next ${Clock.hm(next.start)}  ${next.title}", color = t.dim, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (cur != null) {
            AsyncImage(
                model = remember(vm.api, cur.item) { vm.artRequest(cur.item) }, contentDescription = null, contentScale = ContentScale.Crop,
                modifier = Modifier.padding(start = 10.dp).size(width = 44.dp, height = 64.dp).clip(RoundedCornerShape(4.dp)),
            )
        }
    }
}

@Composable
private fun EmptyState(vm: AppVm, t: WbtvTheme, modifier: Modifier) {
    val scope = rememberCoroutineScope()
    Column(
        modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            vm.status ?: "No channels yet — add a library in the Videodyne web UI",
            color = t.txt, fontSize = 14.sp,
        )
        Spacer(Modifier.height(14.dp))
        Button(onClick = { scope.launch { vm.refresh(true) } }, colors = ButtonDefaults.buttonColors(containerColor = t.sel)) {
            Text("Try again", color = t.selTxt)
        }
    }
}

// ------------------------------------------------------------------ the guide

@Composable
private fun GuideList(vm: AppVm, t: WbtvTheme, modifier: Modifier, onTune: (Int) -> Unit, onInfo: (Programme) -> Unit) {
    if (vm.allChannels.isEmpty()) { EmptyState(vm, t, modifier); return }
    LazyColumn(modifier.fillMaxWidth()) {
        item { ChipRow(vm, t) }
        // A station chip is a page of its own: its rows carry one box per track on the band's window, and no
        // channel row sits above them. Every other chip is the channel list, with no band pinned under it.
        if (PhoneNav.rows(vm.musicPage) == PhoneNav.Rows.STATIONS) {
            items(vm.channels, key = { it.id }) { ch -> MusicBandRow(vm, t, ch, onTune, onInfo) }
        } else {
            itemsIndexed(vm.channels, key = { _, c -> c.id }) { i, ch -> GuideRow(vm, t, ch, i, onTune, onInfo) }
        }
        item { Spacer(Modifier.height(20.dp)) }
    }
}

/**
 * One rotation on the band: the channel's name, and its tracks as boxes a thumb flicks sideways.
 *
 * The boxes are `MusicBand.cells` - each track clipped to the band's window, a programme with no list falling
 * back to its own half hour - and a tap keeps the rule the guide rows keep: a box on air tunes the channel, and
 * any other explains itself in the sheet.
 *
 * It carries the guide row's own header - 15 sp bold number and name in the same accent - and the phone's 4 dp
 * box corner, so the band reads as the same list rather than a second screen's widget.
 */
@Composable
private fun MusicBandRow(vm: AppVm, t: WbtvTheme, ch: Channel, onTune: (Int) -> Unit, onInfo: (Programme) -> Unit) {
    val cells = vm.bandCells(ch)
    val index = vm.channels.indexOfFirst { it.id == ch.id }
    Column(Modifier.fillMaxWidth().background(t.panel)) {
        Row(
            Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("${ch.number ?: ""}", color = t.accent, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(50.dp))
            Text(
                ch.name, color = t.txt, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            if (vm.playingId == ch.id) Text("▶  now", color = t.accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        }
        LazyRow(
            Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            itemsIndexed(cells, key = { i, cell -> "${cell.program}:$i" }) { _, cell ->
                // The five-second tick re-derives this box alone, not the row it sits in
                // (`159-android-perf/05`).
                val on by remember(cell) { derivedStateOf { cell.start <= vm.nowSec && cell.end > vm.nowSec } }
                Column(
                    Modifier.width(136.dp).clip(RoundedCornerShape(4.dp))
                        .background(if (on) t.cell2 else t.cell)
                        .clickable {
                            val prog = vm.bandProgramme(ch, cell) ?: return@clickable
                            when {
                                prog.airsAt(vm.nowSec) && index >= 0 -> onTune(index)
                                else -> { if (index >= 0) vm.selectForDetail(index, prog); onInfo(prog) }
                            }
                        }
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                ) {
                    Text(
                        cell.title.ifBlank { "Untitled" }, color = t.txt, fontSize = 12.sp,
                        maxLines = 2, overflow = TextOverflow.Ellipsis,
                    )
                    Text(vm.bandLabel(cell), color = t.dim, fontSize = 10.sp)
                }
            }
        }
        if (cells.isEmpty()) {
            Text("Nothing on this station in the window", color = t.dim, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
        }
    }
}

/**
 * One channel in the guide: tapping the header opens its programmes, tapping a programme tunes it if
 * it is on air and explains itself if it is not. There is no grid: a phone is 6 cm wide and a
 * two-hour timeline does not fit — the list is the guide.
 */
@Composable
@OptIn(ExperimentalFoundationApi::class)
private fun GuideRow(vm: AppVm, t: WbtvTheme, ch: Channel, index: Int, onTune: (Int) -> Unit, onInfo: (Programme) -> Unit) {
    var open by remember(ch.id) { mutableStateOf(false) }
    val programmes = vm.programmes[ch.id].orEmpty()
    val playing = vm.playingId == ch.id
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().clickable { open = !open }
                .background(if (playing) t.cell2 else t.panel).padding(horizontal = 12.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("${ch.number ?: ""}", color = t.accent, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(50.dp))
            Text(
                ch.name, color = t.txt, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
            )
            Text(if (open) "▴  ${programmes.size}" else "▾  ${programmes.size}", color = t.dim, fontSize = 12.sp)
        }
        if (open) {
            for (p in programmes.take(14)) {
                val live = p.airsAt(vm.nowSec)
                val past = p.end <= vm.nowSec
                Row(
                    Modifier.fillMaxWidth()
                        // a tap on an airing programme tunes it, a tap on any other explains it, and a held
                        // row asks about either - which is what the sheet is for
                        .combinedClickable(
                            onClick = { if (live) onTune(index) else { vm.selectForDetail(index, p); onInfo(p) } },
                            onLongClick = { vm.selectForDetail(index, p); onInfo(p) },
                        )
                        .background(if (live) t.cell2 else t.cell).padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // "10:30 PM" is wider than "22:30": the column carries the meridiem without wrapping
                    Text("${Clock.hm(p.start)}", color = if (live) t.accent else t.dim, fontSize = 12.sp, modifier = Modifier.width(62.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            p.title, color = if (past) t.dim else t.txt, fontSize = 13.sp, maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val sub = if (p.subtitle.isNotBlank()) (if (p.season != null && p.episode != null) "S${p.season}E${p.episode} · " else "") + p.subtitle else ""
                        if (sub.isNotBlank()) Text(sub, color = t.dim, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (live) Text("ON AIR", color = t.accent, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

/**
 * What one thing is, and what may be done with it.
 *
 * The sheet the television draws on a held OK, on a phone (`58-anod/a4`), asked about a guide row, a rail
 * tile or an episode (`58-anod/a5`): the metadata `Sheet` reads out of whichever source it was built from,
 * and the `InfoAction` list `AppVm.showSheet` built out of `/api/items/:id`, `/vod/:id/verdict` and the
 * viewer's stored place, drawn as chips a thumb can hit. A title the server cannot serve gets one sentence
 * instead of a chip, so nothing here is a control that would 404.
 */
@Composable
private fun ItemSheet(vm: AppVm, t: WbtvTheme, s: Sheet) {
    val start = s.start
    val end = s.end
    AlertDialog(
        onDismissRequest = { vm.closeSheet() },
        containerColor = t.panel,
        confirmButton = { TextButton(onClick = { vm.closeSheet() }) { Text("Close", color = t.accent) } },
        title = { Text(s.title, color = t.txt) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    val poster = s.posterId
                    if (poster > 0) {
                        AsyncImage(
                            model = remember(vm.api, poster) { vm.artRequest(poster) }, contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.width(84.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(4.dp)),
                        )
                    }
                    Column(Modifier.weight(1f)) {
                        if (s.sub.isNotBlank()) Text(s.sub, color = t.accent, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        val meta = listOfNotNull(
                            // a guide row airs between two times; a library tile airs at none, so it draws none
                    if (start != null && end != null) Clock.range(start, end) else null,
                            s.year?.toString(),
                            s.mpaa?.ifBlank { null },
                            s.genres.take(3).joinToString(", ").ifBlank { null },
                        ).joinToString("  ·  ")
                        if (meta.isNotBlank()) Text(meta, color = t.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                        if (s.studios.isNotEmpty()) {
                            Text(s.studios.joinToString(), color = t.dim, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                if (s.plot.isNotBlank()) Text(s.plot, color = t.txt, fontSize = 13.sp, modifier = Modifier.padding(top = 10.dp))
                val cast = s.cast.take(6).joinToString()
                if (cast.isNotBlank()) Text("Starring: $cast", color = t.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
                // the actions the server has already agreed to, or the sentence that says why there are none
                if (s.actions.isEmpty()) {
                    Text(
                        s.refusal ?: "Nothing to play for this one.",
                        color = t.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 12.dp),
                    )
                } else {
                    Row(
                        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        s.actions.forEachIndexed { i, action ->
                            Text(
                                InfoActions.label(action, s.place, s.verdict),
                                color = t.selTxt, fontSize = 13.sp, fontWeight = FontWeight.Bold,
                                modifier = Modifier.clip(RoundedCornerShape(50)).background(t.sel)
                                    .clickable { vm.takeSheetAction(i) }
                                    .padding(horizontal = 14.dp, vertical = 8.dp),
                            )
                        }
                    }
                }
            }
        },
    )
}

// ------------------------------------------------------------------ settings

@Composable
private fun PhoneSettings(vm: PhoneAppVm, t: WbtvTheme, modifier: Modifier) {
    val first = vm.firstRun
    var address by remember { mutableStateOf(vm.server) }
    var pin by remember { mutableStateOf("") }
    var byHand by remember { mutableStateOf(false) }
    var accessKey by remember { mutableStateOf(vm.api.key) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(vm.server) { vm.loadServerSettings() }

    Column(
        modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(if (first) "Welcome to Videodyne" else "Settings", color = t.txt, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text(
            if (first) "Point this app at the server that makes your channels — the same one the TV app and the web guide use."
            else "This is the touch app: tap a channel to watch it, tap a programme to read what it is.",
            color = t.dim, fontSize = 12.sp,
        )
        Heading("Connection", t)
        // the one line a first-time user needs: this app now belongs to that server, and nothing was copied
        // by hand. Silent until a request actually reaches the server, because there is nothing to confirm.
        Pairing.notice(null, vm.connected)?.let { said ->
            Text("✓ $said", color = t.sel, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        }
        OutlinedTextField(
            value = address, onValueChange = { address = it; error = null }, singleLine = true,
            label = { Text("Server address") }, placeholder = { Text("192.168.1.110:8420") },
            modifier = Modifier.fillMaxWidth(),
        )
        // The PIN first: it is the whole of the setup for anyone who did not build the server, and the key
        // below is for a device that was handed one by hand.
        OutlinedTextField(
            value = pin, onValueChange = { pin = it; error = null }, singleLine = true,
            label = { Text("PIN from the server's screen") }, modifier = Modifier.fillMaxWidth(),
        )
        error?.let { Text(it, color = Color(0xFFFF8A8A), fontSize = 12.sp) }
        Button(
            onClick = { busy = true; vm.pairWithPin(address, pin) { e -> busy = false; error = e } },
            colors = ButtonDefaults.buttonColors(containerColor = t.sel),
        ) { Text(if (busy) "Pairing…" else "Pair this device", color = t.selTxt) }
        Text(
            "On the server, open Setup ▸ Access ▸ Pair a device: it shows eight characters, good once and for five minutes, and the address to put above.",
            color = t.dim, fontSize = 11.sp,
        )
        TextButton(onClick = { byHand = !byHand }) {
            Text(if (byHand) "Hide the access key" else "Or enter an access key by hand", color = t.accent, fontSize = 12.sp)
        }
        if (byHand) {
            OutlinedTextField(
                value = accessKey, onValueChange = { accessKey = it; error = null }, singleLine = true,
                label = { Text("Access key, only if the server has a password") }, modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = { busy = true; vm.connect(address, accessKey) { e -> busy = false; error = e } },
                colors = ButtonDefaults.buttonColors(containerColor = t.cell),
            ) { Text(if (busy) "Connecting…" else if (first) "Connect" else "Save address", color = t.txt) }
        }

        if (vm.server.isNotBlank()) {
            Heading("Appearance", t)
            for (row in Themes.chunked(3)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (th in row) Pill(th.label, th.id == t.id, t) { vm.setTheme(th.id) }
                }
            }

            Heading("On the server — every screen and every app", t)
            if (vm.serverSettings == null) {
                Text(vm.settingsNote ?: "Loading the server's settings…", color = t.dim, fontSize = 12.sp)
            } else {
                Toggle("Ad breaks", vm.serverBool("adsEnabled"), t) { vm.setServerSetting("adsEnabled", it) }
                Toggle("\"Coming up next\" announcements", vm.serverBool("promosEnabled"), t) { vm.setServerSetting("promosEnabled", it) }
                Toggle("Automatic rescans", vm.serverBool("autoScan"), t) { vm.setServerSetting("autoScan", it) }
                Toggle("Channel logo", vm.serverBool("channelBug"), t) { vm.setServerSetting("channelBug", it) }
                Toggle("Station idents", vm.serverBool("identsEnabled"), t) { vm.setServerSetting("identsEnabled", it) }
                Toggle("Closedown overnight", vm.serverBool("signOffEnabled"), t) { vm.setServerSetting("signOffEnabled", it) }
                Toggle("Schedule by time of day", vm.serverBool("autoDaypart"), t) { vm.setServerSetting("autoDaypart", it) }
                Toggle("Match ads to the era", vm.serverBool("eraAds"), t) { vm.setServerSetting("eraAds", it) }

                // Setup's two Channel assignment settings, from the one description both clients draw: a title
                // that fits several channels, and one found in two libraries. Both decide what the planner puts
                // on air, so the view model reads the guide again after either
                Heading("Channel assignment", t)
                for (row in Assignments.rows) {
                    val at = Assignments.current(vm.serverText(row.key), row.options)
                    Text(row.label, color = t.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for ((value, label) in row.options) {
                            Pill(label, at == value, t) { vm.setServerSetting(row.key, value) }
                        }
                    }
                }

                Heading("Pause and rewind", t)
                Text(
                    "How much television the server keeps behind the live edge; pausing and rewinding use it.",
                    color = t.dim, fontSize = 12.sp,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((label, mins) in listOf("Off" to 0, "5 min" to 5, "10 min" to 10, "20 min" to 20)) {
                        Pill(label, vm.serverInt("pauseBufferMinutes") == mins, t) { vm.setServerSetting("pauseBufferMinutes", mins) }
                    }
                }

                Heading("Stream size", t)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((label, h) in listOf("720p" to 720, "576p" to 576, "480p" to 480)) {
                        Pill(label, vm.serverInt("streamHeight") == h, t) { vm.setServerSetting("streamHeight", h) }
                    }
                }

                Spacer(Modifier.height(6.dp))
                Button(onClick = { vm.scanNow() }, colors = ButtonDefaults.buttonColors(containerColor = t.cell)) {
                    Text("Scan the library now", color = t.txt)
                }
                vm.settingsNote?.let { Text(it, color = t.accent, fontSize = 12.sp) }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun Heading(text: String, t: WbtvTheme) {
    Text(text, color = t.accent, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
}

/** A rounded, thumb-sized choice: themes, buffer sizes, stream heights. */
@Composable
private fun Pill(text: String, on: Boolean, t: WbtvTheme, onClick: () -> Unit) {
    Text(
        text,
        color = if (on) t.selTxt else t.txt,
        fontSize = 12.sp,
        fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
        modifier = Modifier.clip(RoundedCornerShape(50)).background(if (on) t.sel else t.cell)
            .clickable { onClick() }.padding(horizontal = 14.dp, vertical = 8.dp),
    )
}

/** A labelled on/off switch; `null` means the server has not answered yet. */
@Composable
private fun Toggle(label: String, value: Boolean?, t: WbtvTheme, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable { onChange(value != true) }.background(t.cell, RoundedCornerShape(8.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, color = t.txt, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Text(
            when (value) { true -> "ON"; false -> "OFF"; null -> "…" },
            color = if (value == true) t.accent else t.dim, fontSize = 12.sp, fontWeight = FontWeight.Bold,
        )
    }
}

