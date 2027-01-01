package com.videodyne.ui

import android.view.LayoutInflater
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.key
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.State
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import com.videodyne.AppVm
import com.videodyne.Assignments
import com.videodyne.BandCell
import com.videodyne.Channel
import com.videodyne.ChannelFilter
import com.videodyne.Clock
import com.videodyne.GuideLayout
import com.videodyne.Mode
import com.videodyne.MusicBand
import com.videodyne.Pairing
import com.videodyne.Programme
import com.videodyne.R
import com.videodyne.SkipPill
import com.videodyne.SkipPlacement
import com.videodyne.Themes
import com.videodyne.TvInset
import com.videodyne.VodRules
import com.videodyne.WbtvTheme
import com.videodyne.Zone
import com.videodyne.themeById
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

// every time of day on this screen is `Clock.hm`; `clock` below is a duration (minutes:seconds), not a clock
private fun clock(s: Double) = "%d:%02d".format((s / 60).toInt(), (s % 60).toInt())

@Composable
fun WbtvRoot(vm: AppVm) {
    val t = themeById(vm.themeId)
    MaterialTheme(colorScheme = darkColorScheme()) {
        BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black)) {
            val u = maxHeight.value / 540f // everything is designed at 540dp tall and scaled from there
            val screenW = maxWidth
            // a set that overscans cuts the frame's edge; every TV page is drawn inside this margin on all
            // four sides, and the guide's first and last rows clear it by the same 5% (54 px at 1080p)
            val inset = TvInset.edge(screenW.value).dp
            val insetY = TvInset.height(maxHeight.value).dp
            val safeW = TvInset.content(screenW.value).dp
            val titleH = if (t.previewRight) 28f * u else 0f
            val headerH = 172f * u
            val pvH = headerH - 24f * u
            val pvW = pvH * 16f / 9f

            if (vm.guideVisible) {
                Column(Modifier.fillMaxSize().background(t.bg).padding(horizontal = inset).padding(top = insetY, bottom = insetY)) {
                    if (t.previewRight) TitleBar(vm, t, u, Modifier.height(titleH.dp))
                    if (vm.mode == Mode.ONDEMAND) {
                        // the library is a mode of the guide: same header, same toolbar strip, other shelves
                        LibraryHeader(vm, t, u, pvW, Modifier.height(headerH.dp))
                        Library(vm, t, u, Modifier.weight(1f))
                    } else {
                        Header(vm, t, u, pvW, Modifier.height(headerH.dp))
                        Toolbar(vm, t, u)
                        Guide(vm, t, u, safeW, Modifier.weight(1f))
                    }
                }
            }

            val inGuide = vm.guideVisible
            val pvAlign = if (t.previewRight) Alignment.TopEnd else Alignment.TopStart
            val pvPad = Modifier.padding(start = 12.dp * u + inset, end = 12.dp * u + inset, top = (12f * u + titleH + insetY.value).dp).size(pvW.dp, pvH.dp)
            // No tune, no surface: the player is built on the first tune, so a first frame that draws the
            // guide does not open a PlayerView for nothing (`159-android-perf/04`).
            if (vm.playingId != null || vm.playingVod != null) {
                PlayerSurface(vm, if (inGuide) Modifier.align(pvAlign).then(pvPad).border(2.dp, t.frame, RoundedCornerShape(3.dp)) else Modifier.fillMaxSize())
            }
            if (vm.playingId == null && vm.playingVod == null && inGuide && vm.mode == Mode.GUIDE) {
                Box(Modifier.align(pvAlign).then(pvPad), Alignment.Center) {
                    Text("Select a channel\nand press OK", color = t.dim, fontSize = (13 * u).sp)
                }
            }

            Osd(vm, t, u)
            SkipPillLayer(vm, t, u)
            if (vm.upNext != null && vm.playingVod != null && !vm.guideVisible) UpNextCard(vm, t, u)
            if (vm.vodMenu && !vm.guideVisible && (vm.playingVod != null || vm.playingId != null)) VodTracksMenu(vm, t, u)
            val loading = vm.status?.startsWith("Loading") == true
            if (loading) {
                Box(Modifier.fillMaxSize().background(Color.Black), Alignment.Center) {
                    Image(painterResource(R.drawable.splash), contentDescription = "Loading your TV guide", modifier = Modifier.fillMaxWidth(0.5f))
                }
            } else vm.status?.let {
                Text(it, color = Color.White, fontSize = (18 * u).sp, modifier = Modifier.align(Alignment.Center).background(Color(0xCC000000), RoundedCornerShape(8.dp)).padding(16.dp))
            }
            // a channel was chosen but is not on screen yet (slow start, or the surf debounce): say so instead of showing a silent black screen
            if (!loading && vm.status == null && vm.buffering && vm.playingId != null && !vm.guideVisible) {
                Text("Tuning…", color = Color.White, fontSize = (16 * u).sp, modifier = Modifier.align(Alignment.Center).background(Color(0x99000000), RoundedCornerShape(8.dp)).padding(horizontal = 16.dp, vertical = 8.dp))
            }
            vm.toast?.let {
                Text(
                    if (vm.menuUndo != null) it + "  ·  Back undoes" else it,
                    color = Color.White, fontSize = (16 * u).sp,
                    modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 48.dp * u).background(Color(0xCC000000), RoundedCornerShape(8.dp)).padding(12.dp),
                )
            }
            if (vm.showSettings) SettingsScreen(vm, t, u)
            vm.sheet?.let { SheetOverlay(vm, t, u) }
        }
    }
}

@Composable
private fun PlayerSurface(vm: AppVm, modifier: Modifier) {
    AndroidView(
        modifier = modifier,
        factory = { ctx -> (LayoutInflater.from(ctx).inflate(R.layout.wbtv_player_view, null) as PlayerView).also { it.player = vm.player } },
        update = { it.player = vm.player },
    )
}

// ------------------------------------------------------------------ title strip (Satellite themes) and header (info panel)

@Composable
private fun TitleBar(vm: AppVm, t: WbtvTheme, u: Float, modifier: Modifier) {
    Row(modifier.fillMaxWidth().background(t.panel).padding(horizontal = 18.dp * u), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(22.dp * u)) {
        Text("Videodyne", color = t.accent, fontSize = (17 * u).sp, fontWeight = FontWeight.Black)
        Text(Clock.stamp(vm.nowSec), color = t.txt, fontSize = (14 * u).sp)
        Text(vm.filter.label.uppercase(), color = t.txt, fontSize = (19 * u).sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun Header(vm: AppVm, t: WbtvTheme, u: Float, pvW: Float, modifier: Modifier) {
    val p = vm.sel.prog
    val ch = vm.channels.getOrNull(vm.sel.ch)
    val side = (pvW + 24f * u + 8f * u).dp
    val startPad = if (t.previewRight) 20.dp * u else side
    val endPad = if (t.previewRight) side else 20.dp * u
    Box(modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(t.top1, t.top2)))) {
        Row(Modifier.fillMaxSize().padding(start = startPad, end = endPad, top = 12.dp * u, bottom = 8.dp * u), horizontalArrangement = Arrangement.spacedBy(14.dp * u)) {
            if (p != null) {
                AsyncImage(
                    model = remember(vm.api, p.item) { vm.artRequest(p.item) }, contentDescription = null, contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxHeight().width((100f * u).dp).clip(RoundedCornerShape(3.dp)).border(2.dp, t.frame, RoundedCornerShape(3.dp)).background(Color.Black),
                )
                Column(Modifier.weight(1f).padding(end = if (t.previewRight) 0.dp else (96 * u).dp)) {
                    val d = vm.detail?.takeIf { it.id == p.item }
                    Text(p.title, color = t.txt, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (p.subtitle.isNotBlank()) {
                        val se = if (p.season != null && p.episode != null) "S${p.season} E${p.episode} – " else ""
                        Text(se + p.subtitle, color = t.accent, fontSize = (14 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    val tag = when { p.airsAt(vm.nowSec) -> "NOW"; p.end <= vm.nowSec -> "EARLIER"; else -> "NEXT" }
                    val genres = (d?.genres ?: p.genres).take(3).joinToString(", ")
                    val meta = listOfNotNull(tag, "${ch?.number ?: ""} ${ch?.name ?: ""}".trim(), Clock.range(p.start, p.end), p.year?.toString(), p.mpaa?.ifBlank { null }, genres.ifBlank { null }).joinToString("  ·  ")
                    Text(meta, color = t.dim, fontSize = (12 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Spacer(Modifier.height(3.dp * u))
                    Text(d?.plot?.ifBlank { null } ?: p.plot.orEmpty(), color = t.txt, fontSize = (13 * u).sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    d?.actors?.takeIf { it.isNotEmpty() }?.let { Text("Starring: " + it.take(5).joinToString { a -> a.name }, color = t.dim, fontSize = (11 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                }
            } else Text(ch?.name ?: "", color = t.txt, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold)
        }
        if (!t.previewRight) Text(Clock.hm(vm.nowSec), color = t.sel, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.TopEnd).padding(14.dp * u))
    }
}

// ------------------------------------------------------------------ filter chips + Settings button

@Composable
private fun Toolbar(vm: AppVm, t: WbtvTheme, u: Float) {
    val filters = vm.visibleFilters
    // The chips take what is left and the two actions keep their own space. A guide whose server offers a
    // channel group adds a chip per group, and past the row's width the weight spacer used to collapse and
    // push "On demand" and "Settings" off the right edge of the screen.
    val strip = rememberLazyListState()
    val onChips = vm.zone == Zone.TOOLBAR && vm.toolbarIdx < filters.size
    LaunchedEffect(onChips, vm.toolbarIdx) {
        // the focused chip is always on screen, and a held key jumps there rather than restarting an animation
        if (onChips) strip.followCursor(vm.toolbarIdx, filters.size, vm.keyHeld)
    }
    Row(
        Modifier.fillMaxWidth().height((30f * u).dp).background(t.panel).padding(horizontal = 12.dp * u),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp * u),
    ) {
        LazyRow(
            Modifier.weight(1f).fillMaxHeight(), state = strip,
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp * u),
        ) {
            itemsIndexed(filters) { i, f ->
                Chip("${f.label}  ${vm.allChannels.count(f.test)}", vm.filter == f, vm.zone == Zone.TOOLBAR && vm.toolbarIdx == i, t, u)
            }
        }
        Chip("▤  On demand", false, vm.zone == Zone.TOOLBAR && vm.toolbarIdx == filters.size, t, u)
        Chip("⚙  Settings", false, vm.zone == Zone.TOOLBAR && vm.toolbarIdx == filters.size + 1, t, u)
    }
}

@Composable
private fun Chip(text: String, active: Boolean, focused: Boolean, t: WbtvTheme, u: Float) {
    val shape = if (t.flat) RectangleShape else RoundedCornerShape(50)
    Box(
        Modifier.clip(shape).background(if (active) t.sel else if (focused) t.cell else Color.Transparent)
            .border(if (focused) 3.dp else 1.dp, if (focused) Color.White else t.dim.copy(alpha = .6f), shape)
            .padding(horizontal = 12.dp * u, vertical = 2.dp * u),
    ) {
        Text(text, color = if (active) t.selTxt else if (focused) Color.White else t.dim, fontSize = (12.5f * u).sp, fontWeight = if (active || focused) FontWeight.Bold else FontWeight.Normal)
    }
}

// ------------------------------------------------------------------ the station page

/**
 * The music and radio page: every station on the chip, its own axis at 24 px a minute with 15-minute
 * ticks, one box per track, and the box on air at the right of the plate. It is the web's band
 * (`public/guideband.js`) with the television's plate and boxes; a short OK tunes the station under the
 * plate and a held OK opens the track's card, which are `AppVm.bandKey`'s.
 *
 * This page never sits under the channel grid: a station chip draws it, and a channel chip draws the grid.
 * That is why one red now line is enough - it is the only one on screen and it is drawn once, over every
 * station row, at `MusicBand.nowPx`'s single x.
 *
 * The short press is what makes a Music Videos or Radio station watchable at all: the card has no play
 * button for a track whose file is resolved at air time (`StationPress`).
 */
@Composable
private fun MusicPage(vm: AppVm, t: WbtvTheme, u: Float, modifier: Modifier) {
    val chans = vm.bandChannels()
    if (chans.isEmpty()) return
    val chW = (152f * u).dp
    val density = LocalDensity.current.density
    val from = vm.nowSec - MusicBand.BEFORE
    val px = (MusicBand.PX * u).toFloat()          // dp per minute on the page's own axis
    val total = ((MusicBand.BEFORE + MusicBand.AFTER) / 60.0 * px).toFloat()
    val scroll = rememberScrollState()
    val headH = (GuideLayout.MUSIC_HEAD * u).dp
    val rowH = (GuideLayout.ROW * u).dp
    val rulerTxt = if (t.rulerTxt != Color.Unspecified) t.rulerTxt else t.dim
    fun xOf(at: Double) = MusicBand.x(at, from, px)
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val capacity = GuideLayout.musicRows(maxHeight.value, u)
        val rows = minOf(capacity, chans.size)
        if (rows <= 0) return@BoxWithConstraints
        // keep the box the cursor is on in view without moving the plate
        LaunchedEffect(vm.bandCh, vm.bandCell) {
            val ch = chans.getOrNull(vm.bandCh) ?: return@LaunchedEffect
            val cell = vm.bandCells(ch).getOrNull(vm.bandCell) ?: return@LaunchedEffect
            runCatching { scroll.animateScrollTo(((xOf(cell.start) - 140f) * density).coerceAtLeast(0f).toInt()) }
        }
        // the station window: the rows the page has, walking with a cursor that would leave them
        val top = GuideLayout.stationWindow(rows, chans.size, vm.bandCh)
        Row(Modifier.fillMaxWidth().height(headH + rowH * rows).background(t.panel)) {
            Column(Modifier.width(chW).fillMaxHeight()) {
                Box(Modifier.height(headH).fillMaxWidth().background(t.head), Alignment.CenterStart) {
                    Text("  " + vm.filter.label.uppercase(), color = rulerTxt, fontSize = (11 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1)
                }
                for (i in 0 until rows) {
                    val ch = chans.getOrNull(top + i)
                    // an empty row keeps the rhythm when the page holds fewer stations than rows
                    if (ch == null) Box(Modifier.height(rowH).fillMaxWidth())
                    else StationPlate(ch, on = vm.bandCh == top + i, playing = vm.playingId == ch.id, t, u, rowH)
                }
            }
            Box(Modifier.weight(1f).fillMaxHeight()) {
                Column(Modifier.fillMaxHeight().horizontalScroll(scroll).width(total.dp)) {
                    Box(Modifier.height(headH).fillMaxWidth().background(t.head)) {
                        var tick = kotlin.math.ceil(from / MusicBand.TICK) * MusicBand.TICK
                        while (tick < from + MusicBand.BEFORE + MusicBand.AFTER) {
                            Text(
                                Clock.hm(tick), color = rulerTxt, fontSize = (12 * u).sp, fontWeight = FontWeight.Bold,
                                maxLines = 1, softWrap = false,
                                modifier = Modifier.offset(x = xOf(tick).dp).padding(top = 3.dp * u, start = 2.dp * u),
                            )
                            tick += MusicBand.TICK
                        }
                    }
                    for (i in 0 until rows) {
                        val ch = chans.getOrNull(top + i) ?: continue
                        Box(Modifier.height(rowH).fillMaxWidth()) {
                            vm.bandCells(ch).forEachIndexed { j, cell ->
                                val w = ((cell.end - cell.start) / 60.0 * px).coerceAtLeast(4.0)
                                LiveBandBox(
                                    vm, cell, t, u, x = xOf(cell.start), w = w,
                                    selected = vm.bandCh == top + i && vm.bandCell == j,
                                )
                            }
                        }
                    }
                }
                // one now line, over every station row; its x follows the same scroll as the boxes, and it
                // crosses the screen's density once because IntOffset is pixels, not dp
                Box(
                    Modifier.offset { IntOffset(MusicBand.nowPx(vm.nowSec, from, px, density, scroll.value).roundToInt(), 0) }
                        .width(2.dp).fillMaxHeight().background(t.now),
                )
            }
        }
    }
}

/**
 * One station on the band's plate: the number and the name in the grid's channel column, down to the
 * gradient it is drawn on and the way the cursor marks it.
 */
@Composable
private fun StationPlate(ch: Channel, on: Boolean, playing: Boolean, t: WbtvTheme, u: Float, rowH: Dp) {
    val labelBg = when {
        on -> Brush.horizontalGradient(listOf(t.sel, t.sel))
        playing -> Brush.horizontalGradient(listOf(t.play1, t.play2))
        else -> Brush.horizontalGradient(listOf(t.chan1, t.chan2))
    }
    Row(
        Modifier.height(rowH).fillMaxWidth().padding(vertical = if (t.flat) 2.dp else 0.dp).background(labelBg)
            .padding(horizontal = 8.dp * u),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp * u),
    ) {
        Text(
            "${ch.number ?: ""}", color = if (on) t.selTxt else if (t.flat) t.txt else t.sel,
            fontWeight = FontWeight.Bold, fontSize = (15 * u).sp, maxLines = 1, softWrap = false,
            modifier = Modifier.widthIn(min = (28 * u).dp),
        )
        Text(
            if (t.flat) ch.name.uppercase() else ch.name, color = if (on) t.selTxt else t.txt,
            fontSize = (12.5f * u).sp, lineHeight = (14f * u).sp,
            fontWeight = if (t.flat) FontWeight.ExtraBold else FontWeight.Normal,
            maxLines = 2, overflow = TextOverflow.Ellipsis,
        )
    }
}

/** One track's box on the band: the grid's cell, with the time it started where a cell carries its episode. */
@Composable
private fun LiveBandBox(vm: AppVm, cell: BandCell, t: WbtvTheme, u: Float, x: Float, w: Double, selected: Boolean) {
    // The five-second tick moves a box's own state, not the page: this composable is the scope that reads
    // the clock, so only the cells whose answer changed re-run (`159-android-perf/05`).
    val past by remember(cell) { derivedStateOf { cell.end <= vm.nowSec } }
    val now by remember(cell) { derivedStateOf { !past && cell.start <= vm.nowSec } }
    BandBox(
        t, u, x = x, w = w, title = cell.title, at = vm.bandLabel(cell),
        selected = selected, past = past, live = now,
    )
}

@Composable
private fun BandBox(t: WbtvTheme, u: Float, x: Float, w: Double, title: String, at: String, selected: Boolean, past: Boolean, live: Boolean) {
    val gap = cellGap(t)
    Box(
        Modifier.offset(x = x.dp).width((w - gap).coerceAtLeast(2.0).toFloat().dp).fillMaxHeight().padding(vertical = 2.dp)
            .clip(cellShape(t)).background(cellFill(t, selected, past))
            .then(cellBorder(t, selected, live && !t.flat)),
    ) {
        Column(Modifier.padding(start = 6.dp * u, end = 4.dp, top = 2.dp * u)) {
            Text(
                title.ifBlank { "Untitled" }, color = cellTxt(t, selected, past), fontWeight = FontWeight.Bold,
                fontSize = (GuideLayout.CELL_TITLE * u).sp, lineHeight = (GuideLayout.CELL_TITLE_LINE * u).sp,
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            Text(
                at, color = cellSub(t, selected), fontSize = (GuideLayout.CELL_SUB * u).sp,
                lineHeight = (GuideLayout.CELL_SUB_LINE * u).sp,
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

// one vocabulary for a box on the guide, so the band's boxes are the grid's boxes
private fun cellShape(t: WbtvTheme) = if (t.flat) RectangleShape else RoundedCornerShape(3.dp)
private fun cellGap(t: WbtvTheme) = if (t.flat) 3f else 2f
private fun cellFill(t: WbtvTheme, selected: Boolean, past: Boolean): Brush = when {
    selected -> Brush.verticalGradient(listOf(t.sel, t.sel))
    past -> Brush.verticalGradient(listOf(t.past, t.past))
    else -> Brush.verticalGradient(listOf(t.cell, t.cell2))
}
private fun cellTxt(t: WbtvTheme, selected: Boolean, past: Boolean): Color = if (selected) t.selTxt else if (past) t.dim else t.txt
private fun cellSub(t: WbtvTheme, selected: Boolean): Color = if (selected) t.selTxt.copy(alpha = .75f) else t.dim
private fun cellBorder(t: WbtvTheme, selected: Boolean, live: Boolean): Modifier = when {
    selected -> Modifier.border(2.dp, t.selLine, cellShape(t))
    live -> Modifier.border(2.dp, t.accent.copy(alpha = .6f), cellShape(t))
    else -> Modifier
}

// ------------------------------------------------------------------ guide grid
//
// Performance notes (a Fire TV stick is slow, and this grid is the busiest screen):
//  - the horizontal scroll is animated, and every cell moves with it. The animated value is only read in the LAYOUT phase
//    (Modifier.offset { ... }), so a scroll animation does not recompose hundreds of cells on every frame.
//  - which cells exist depends on where the view is heading (the target), not on the animated value, so it only changes when you move.
//  - "past" / "now showing" are derived per cell, so the clock ticking does not recompose the whole grid.

@Composable
private fun Guide(vm: AppVm, t: WbtvTheme, u: Float, totalW: Dp, modifier: Modifier) {
    // a station chip and a television chip are two different pages: they never share a scale or a ruler
    if (vm.musicPage) {
        MusicPage(vm, t, u, modifier)
        return
    }
    val chW = (152f * u).dp   // the plate: a number and a name, not a fifth of the screen
    val headH = (GuideLayout.RULER * u).dp
    val dpPerMin = (totalW - chW).value / AppVm.SPAN_MIN.toFloat()
    val viewRel = animateFloatAsState(((vm.viewStart - vm.epgFrom)).toFloat(), tween(220), label = "scroll") // a State: read it late
    val listState = rememberLazyListState()
    val rulerTxt = if (t.rulerTxt != Color.Unspecified) t.rulerTxt else t.dim

    // keep the selected row on screen. A target already in the window moves nothing and a held key jumps,
    // so a repeat walks the guide a screenful at a time instead of restarting one animation per press.
    LaunchedEffect(vm.sel.ch, vm.channels.size) {
        val (first, last) = listState.visibleWindow()
        // walking down keeps one screenful of rows above the cursor, as the window always has
        val at = if (first >= 0 && last >= first && vm.sel.ch > last) (vm.sel.ch - (last - first)).coerceAtLeast(0) else vm.sel.ch
        listState.followCursor(vm.sel.ch, vm.channels.size, vm.keyHeld, at)
    }

    Column(modifier.fillMaxWidth().background(t.bg)) {
        TimeRuler(vm, u, chW, headH, dpPerMin, viewRel, t, rulerTxt)
        // the rows fill everything under the ruler: no band is reserved, and each row stretches so the
        // last one ends at the bottom edge (`GuideLayout.plan`)
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            // this box is already below the ruler, and plan's area includes it: hand it the whole guide area
            val plan = GuideLayout.plan(maxHeight.value + GuideLayout.RULER * u, vm.channels.size, u)
            val rowH = plan.rowH.dp
            Box(Modifier.fillMaxWidth().height(rowH * plan.gridRows)) {
                LazyColumn(state = listState, modifier = Modifier.fillMaxSize()) {
                    itemsIndexed(vm.channels, key = { _, c -> c.id }) { i, ch ->
                        ChannelRow(vm, t, u, ch, i, chW, rowH, dpPerMin, viewRel)
                    }
                }
                // "now" marker: positioned and shown/hidden in the layout/draw phase, never by recomposing
                val nowX = { ((vm.nowSec - vm.epgFrom - viewRel.value) / 60.0 * dpPerMin).toFloat() }
                Box(
                    Modifier.offset { IntOffset((chW + nowX().dp).roundToPx(), 0) }.width(2.dp).fillMaxHeight()
                        .graphicsLayer { alpha = if (nowX() >= 0f) 1f else 0f }.background(t.now),
                )
            }
        }
    }
}

@Composable
private fun TimeRuler(vm: AppVm, u: Float, chW: Dp, headH: Dp, dpPerMin: Float, viewRelState: State<Float>, t: WbtvTheme, rulerTxt: Color) {
    val viewRel = viewRelState.value // only this small row recomposes while the guide scrolls
    Row(Modifier.fillMaxWidth().height(headH).background(t.head)) {
        Box(Modifier.width(chW).fillMaxHeight(), Alignment.CenterStart) { Text("  CHANNEL", color = rulerTxt, fontSize = (11 * u).sp, fontWeight = FontWeight.Bold) }
        Box(Modifier.weight(1f).fillMaxHeight()) {
            var tick = (((vm.epgFrom + viewRel) / 1800).toLong() * 1800).toDouble()
            while (tick < vm.epgFrom + viewRel + AppVm.SPAN_MIN * 60 + 1800) {
                val x = ((tick - vm.epgFrom - viewRel) / 60.0 * dpPerMin).toFloat()
                if (x > -40) Text("| " + Clock.hm(tick), color = rulerTxt, fontSize = (12 * u).sp, fontWeight = FontWeight.Bold, modifier = Modifier.offset(x = x.dp).padding(top = 3.dp * u))
                tick += 1800
            }
        }
    }
}

@Composable
private fun ChannelRow(vm: AppVm, t: WbtvTheme, u: Float, ch: Channel, index: Int, chW: Dp, rowH: Dp, dpPerMin: Float, viewRel: State<Float>) {
    val playing = vm.playingId == ch.id
    val selRow = t.flat && vm.zone == Zone.GRID && vm.sel.ch == index // flat themes highlight the whole channel box of the selected row
    val labelBg = when {
        selRow -> Brush.horizontalGradient(listOf(t.sel, t.sel))
        playing -> Brush.horizontalGradient(listOf(t.play1, t.play2))
        else -> Brush.horizontalGradient(listOf(t.chan1, t.chan2))
    }
    Row(Modifier.fillMaxWidth().height(rowH)) {
        Row(
            Modifier.width(chW).fillMaxHeight().padding(vertical = if (t.flat) 2.dp else 0.dp).background(labelBg).padding(horizontal = 8.dp * u),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp * u),
        ) {
            Text("${ch.number ?: ""}", color = if (selRow) t.selTxt else if (t.flat) t.txt else t.sel, fontWeight = FontWeight.Bold, fontSize = (15 * u).sp, maxLines = 1, softWrap = false, modifier = Modifier.widthIn(min = (28 * u).dp)) // four-digit numbers (1700) used to wrap
            Text(
                if (t.flat) ch.name.uppercase() else ch.name, color = if (selRow) t.selTxt else t.txt, fontSize = (12.5f * u).sp, lineHeight = (14f * u).sp,
                fontWeight = if (t.flat) FontWeight.ExtraBold else FontWeight.Normal, maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
        }
        Box(Modifier.weight(1f).fillMaxHeight().clip(RectangleShape)) {
            val spanSec = AppVm.SPAN_MIN * 60
            val target = vm.epgFrom + (vm.viewStart - vm.epgFrom) // where the view is heading; cells are chosen from this, with a margin for the animation
            val selProgId = if (vm.zone == Zone.GRID && vm.sel.ch == index) vm.sel.prog?.id else null
            for (p in vm.programmes[ch.id].orEmpty()) {
                if (p.end < target - 5400 || p.start > target + spanSec + 5400) continue
                val w = ((p.end - p.start) / 60.0 * dpPerMin).toFloat()
                val xAtRest = ((p.start - target) / 60.0 * dpPerMin).toFloat()
                key(p.id) {
                    Cell(vm, t, u, p, selected = selProgId == p.id, w = w, clipPad = if (xAtRest < 0) (-xAtRest).coerceIn(0f, (w - 20f).coerceAtLeast(0f)) else 0f, // never negative: a very short cell used to crash the app here
                        epgFrom = vm.epgFrom, dpPerMin = dpPerMin, viewRel = viewRel)
                }
            }
        }
    }
}

@Composable
private fun Cell(vm: AppVm, t: WbtvTheme, u: Float, p: Programme, selected: Boolean, w: Float, clipPad: Float, epgFrom: Double, dpPerMin: Float, viewRel: State<Float>) {
    val past by remember(p) { derivedStateOf { p.end <= vm.nowSec } }
    val live by remember(p) { derivedStateOf { p.airsAt(vm.nowSec) } }
    val shape = cellShape(t)
    val txt = cellTxt(t, selected, past)
    val sub = cellSub(t, selected)
    val gap = cellGap(t)
    Box(
        Modifier.offset { IntOffset((((p.start - epgFrom - viewRel.value) / 60.0 * dpPerMin).toFloat() + gap / 2).dp.roundToPx(), 0) }
            .width((w - gap).coerceAtLeast(2f).dp).fillMaxHeight().padding(vertical = 2.dp)
            .clip(shape).background(cellFill(t, selected, past))
            .then(cellBorder(t, selected, live && !t.flat)),
    ) {
        Column(Modifier.padding(start = (6f * u + clipPad.coerceAtLeast(0f)).dp, end = 4.dp, top = 2.dp * u)) {
            // A title takes two lines when it must (the owner saw `Linki...` and `Flo Rid...`); the subtitle
            // is the row's second line only when the title settled on one, so two lines never overlap it.
            var titleLines by remember(p.id, w) { mutableStateOf(1) }
            Text(
                p.title, color = txt, fontWeight = FontWeight.Bold, fontSize = (GuideLayout.CELL_TITLE * u).sp,
                lineHeight = (GuideLayout.CELL_TITLE_LINE * u).sp,
                maxLines = 2, overflow = TextOverflow.Ellipsis,
                onTextLayout = { titleLines = it.lineCount },
            )
            if (titleLines <= 1) {
                val s = if (p.subtitle.isNotBlank()) (if (p.season != null && p.episode != null) "S${p.season}E${p.episode} - " else "") + p.subtitle else p.year?.toString().orEmpty()
                Text(
                    s, color = sub, fontSize = (GuideLayout.CELL_SUB * u).sp,
                    lineHeight = (GuideLayout.CELL_SUB_LINE * u).sp,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

// ------------------------------------------------------------------ on-screen banner (what's on, progress, minutes left, pause state)

@Composable
private fun Osd(vm: AppVm, t: WbtvTheme, u: Float) {
    val nowMs by produceState(System.currentTimeMillis()) { while (true) { delay(1000); value = System.currentTimeMillis() } }
    val visible = (vm.osdUntil > nowMs && !vm.guideVisible) || vm.osdDigits.isNotEmpty()
    if (!visible || vm.showSettings) return
    BoxWithConstraints(Modifier.fillMaxSize()) {
        Column(
            Modifier.align(Alignment.BottomStart).padding(start = 48.dp * u, end = 48.dp * u, bottom = 36.dp * u).fillMaxWidth()
                .background(t.panel.copy(alpha = .92f), RoundedCornerShape(8.dp)).border(1.dp, t.frame, RoundedCornerShape(8.dp)).padding(14.dp * u),
        ) {
            if (vm.osdDigits.isNotEmpty()) {
                Text(vm.osdDigits + "_", color = t.sel, fontSize = (34 * u).sp, fontWeight = FontWeight.Bold)
            } else if (vm.playingVod != null) {
                // a file is not a channel: its own title, its own length, and no live edge to be behind
                val (at, dur) = vm.vodNow()
                Text(vm.playingVod?.title.orEmpty(), color = t.txt, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val frac = VodRules.fraction(at, dur).toFloat()
                Row(Modifier.padding(vertical = 6.dp * u), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp * u)) {
                    Box(Modifier.weight(1f).height((8f * u).dp).clip(RoundedCornerShape(50)).background(t.dim.copy(alpha = .35f))) {
                        Box(Modifier.fillMaxWidth(frac).fillMaxHeight().background(t.accent))
                    }
                    Text(VodRules.clock(at) + " / " + VodRules.clock(dur), color = t.txt, fontSize = (14 * u).sp)
                    // the rate it is playing at, beside its own clock: a film at 1.25x must say so
                    Text(
                        com.videodyne.LiveRules.speedLabel(vm.vodSpeed), color = if (vm.vodSpeed == 1f) t.dim else t.sel,
                        fontSize = (14 * u).sp, fontWeight = FontWeight.Bold,
                    )
                }
                if (vm.paused) Text("⏸  PAUSED", color = t.sel, fontSize = (16 * u).sp, fontWeight = FontWeight.Bold)
                Text(
                    if (vm.paused) "OK resumes  ·  ← →  seek  ·  ⏪ ⏩  speed  ·  INFO  subtitles and audio  ·  Back leaves the film"
                    else "OK pauses  ·  ← →  seek  ·  ⏪ ⏩  speed  ·  INFO  subtitles and audio  ·  Back leaves the film",
                    color = t.dim, fontSize = (12 * u).sp,
                )
            } else {
                val ch = vm.allChannels.firstOrNull { it.id == vm.playingId }
                val behind = if (vm.behindSec > 20) vm.behindSec else 0.0           // a few seconds of live latency is normal
                val at = nowMs / 1000.0 - behind                                    // the broadcast time we are actually watching
                val cur = vm.currentProgramme(ch, at)
                val next = vm.nextProgramme(ch, at)
                // a rotation is a programme of tracks: the one playing is the box the clock is inside, and the
                // band's own answer says what it is. The picture behind this banner is the server's - cover
                // art, now playing, waveform and the lyric line are drawn into it (src/broadcaster.js) - so
                // nothing here paints over that; the banner names the track and its art instead.
                val rotation = ch != null && (MusicBand.medium(ch) == "music" || MusicBand.medium(ch) == "radio")
                val plays = if (cur != null) MusicBand.tracks(cur) else emptyList()
                val curTrk = plays.firstOrNull { it.start <= at && at < it.end }
                val nextTrk = curTrk?.let { t -> plays.firstOrNull { it.start >= t.end - 1 } }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp * u)) {
                    if (rotation && curTrk != null && curTrk.item > 0) {
                        AsyncImage(
                            model = remember(vm.api, curTrk.item) { vm.artRequest(curTrk.item) }, contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.width((54 * u).dp).height((54 * u).dp).clip(RoundedCornerShape(4.dp)).background(Color.Black),
                        )
                    }
                    Text("${ch?.number ?: ""}", color = t.sel, fontSize = (30 * u).sp, fontWeight = FontWeight.Bold)
                    Text(ch?.name ?: "", color = t.txt, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.weight(1f))
                    val state = if (vm.paused) "⏸  PAUSED" else if (behind > 0) "⏪  ${clock(behind)} behind live" else ""
                    if (state.isNotEmpty()) Text(state, color = t.sel, fontSize = (16 * u).sp, fontWeight = FontWeight.Bold)
                }
                if (cur != null) {
                    val title = curTrk?.title ?: (cur.title + if (cur.subtitle.isNotBlank()) " – " + cur.subtitle else "")
                    Text(title, color = t.txt, fontSize = (16 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val start = curTrk?.start ?: cur.start
                    val end = curTrk?.end ?: cur.end
                    val frac = ((at - start) / (end - start).coerceAtLeast(1.0)).coerceIn(0.0, 1.0).toFloat() // a zero-length programme must not give NaN
                    val left = kotlin.math.ceil((end - at) / 60).toInt().coerceAtLeast(1)
                    Row(Modifier.padding(vertical = 6.dp * u), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp * u)) {
                        Box(Modifier.weight(1f).height((8f * u).dp).clip(RoundedCornerShape(50)).background(t.dim.copy(alpha = .35f))) {
                            Box(Modifier.fillMaxWidth(frac).fillMaxHeight().background(t.accent))
                        }
                        Text("$left min left  ·  until ${Clock.hm(end)}", color = t.txt, fontSize = (14 * u).sp)
                    }
                } else Text("Adverts and announcements", color = t.txt, fontSize = (16 * u).sp, fontWeight = FontWeight.Bold)
                if (nextTrk != null) Text("Next: ${nextTrk.title}   (${Clock.hm(nextTrk.start)})", color = t.dim, fontSize = (14 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                else if (next != null) Text("Next: ${next.title}   (${Clock.hm(next.start)})", color = t.dim, fontSize = (14 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (vm.canNext) {
                    // a rotation's next track, from the same answer's own `canNext`: a music or radio channel,
                    // a track on air with time left, and nobody else's schedule to touch
                    Row(
                        Modifier.padding(top = 6.dp * u).clip(RoundedCornerShape(50)).background(t.accent.copy(alpha = .82f))
                            .padding(horizontal = 14.dp * u, vertical = 4.dp * u),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp * u),
                    ) {
                        Text("⏭  Next song", color = t.selTxt, fontSize = (15 * u).sp, fontWeight = FontWeight.Bold)
                        Text("hold OK or the next key", color = t.selTxt.copy(alpha = .85f), fontSize = (11 * u).sp)
                    }
                }
                // the keys named here are the ones a Fire TV remote carries: the arrows seek, the media keys
                // it does not have do not appear (owner, 2026-12-30)
                if (vm.paused) Text("OK resumes  ·  → fast-forwards to the live edge", color = t.dim, fontSize = (12 * u).sp)
                else if (behind > 0) Text("→ fast-forwards to the live edge, held", color = t.dim, fontSize = (12 * u).sp)
                else if (vm.canSkip) Text("Ads are on air  ·  hold OK to skip them", color = t.dim, fontSize = (12 * u).sp)
                else if (vm.canNext) Text("A track is on air  ·  hold OK or press next to cut to the next one", color = t.dim, fontSize = (12 * u).sp)
                // the key the banner names is the one the ruling does: the remote's own info button, which
                // the film's banner already names for the file's menu
                else Text("INFO opens the subtitles and audio this channel carries", color = t.dim, fontSize = (12 * u).sp)
                Text("← →  rewind and fast-forward  ·  Back leaves the channel  ·  OK opens the guide", color = t.dim, fontSize = (12 * u).sp)
            }
        }
    }
}

// ------------------------------------------------------------------ Skip Ads, over the picture

/**
 * The Skip Ads pill, drawn over the picture for as long as the server says the break on air may be cut.
 *
 * It does not live in the banner. `Osd()` draws for five seconds after a key and then returns, so a pill
 * inside it went away while the break ran on, and the only press left was a held OK nobody was told
 * about. `SkipPill.state` is the rule - the server's `canSkip`, a channel rather than a film, no screen over
 * the picture, and the dimmed ending state while the picture is still inside a break the answer closed -
 * and it takes no banner window in either direction. The press stays the held OK
 * `AppVm.playerKey` already answers: nothing under the picture holds Compose focus, so a ring of its own
 * is `167-skip-ads-button-parity/02-tv-skip-focus`, which waits on the owner.
 */
@Composable
private fun SkipPillLayer(vm: AppVm, t: WbtvTheme, u: Float) {
    val covered = vm.guideVisible || vm.showSettings
    val state = vm.skipPill
    if (!SkipPill.visible(state)) return
    val live = state == SkipPill.State.ENABLED
    // the same arithmetic the phone uses, at the television's scale: bottom-right of the safe area, and a
    // pill that is a finger tall whatever the u scale says (a D-pad press is not a finger, but the row must
    // not shrink under a 1080p scale either)
    Box(Modifier.fillMaxSize()) {
        Row(
            Modifier.align(Alignment.BottomEnd).padding(bottom = 40.dp * u, end = 48.dp * u)
                .heightIn(min = SkipPlacement.HEIGHT_DP.dp)
                .clip(RoundedCornerShape(50)).background(t.sel.copy(alpha = if (live) .78f else .45f))
                .padding(horizontal = 18.dp * u, vertical = 8.dp * u),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp * u),
        ) {
            Text(SkipPill.label(state), color = if (live) t.selTxt else t.selTxt.copy(alpha = .7f), fontSize = (18 * u).sp, fontWeight = FontWeight.Bold)
            Text(SkipPill.hint(focusable = false), color = t.selTxt.copy(alpha = .85f), fontSize = (12 * u).sp)
        }
    }
}

// ------------------------------------------------------------------ Up next, at the end of an episode

/**
 * The card an episode draws when it ends: the one after it, and Play now / Cancel. It stands over the stopped
 * picture and nothing plays by itself, so the card can wait as long as the room is empty.
 */
@Composable
private fun UpNextCard(vm: AppVm, t: WbtvTheme, u: Float) {
    val next = vm.upNext ?: return
    Box(Modifier.fillMaxSize().background(Color(0x88000000)), Alignment.Center) {
        Column(
            Modifier.fillMaxWidth(0.52f).background(t.panel.copy(alpha = .97f), RoundedCornerShape(8.dp))
                .border(2.dp, t.frame, RoundedCornerShape(8.dp)).padding(18.dp * u),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("Up next", color = t.accent, fontSize = (13 * u).sp, fontWeight = FontWeight.Bold)
            Text(
                com.videodyne.Episodes.name(next), color = t.txt, fontSize = (21 * u).sp, fontWeight = FontWeight.Bold,
                maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
            Row(Modifier.padding(top = 12.dp * u), horizontalArrangement = Arrangement.spacedBy(10.dp * u)) {
                TrackCell("Play now", vm.cardSel == 0, t, u)
                TrackCell("Cancel", vm.cardSel == 1, t, u)
            }
            Text("← →  choose  ·  OK  take  ·  Back  keep the stopped picture", color = t.dim, fontSize = (10.5f * u).sp, modifier = Modifier.padding(top = 8.dp * u))
        }
    }
}

// ------------------------------------------------------------------ the file's tracks menu (CC)

/**
 * The Subtitles/Audio menu over the picture: Off first, then every subtitle track on the left and every audio
 * stream on the right. A film's rows come from `GET /vod/:id/tracks` and a channel's from the renditions its
 * master lists, and both are the same `LiveTracks.TrackRows`, so this is one look and not two. The remote's
 * arrows move between the two columns and inside one, and OK takes the cell; `AppVm.trackKey` owns the choice,
 * so a cell here is drawn from state rather than held in itself.
 */
@Composable
private fun VodTracksMenu(vm: AppVm, t: WbtvTheme, u: Float) {
    val rows = vm.menuRows
    Column(
        Modifier.fillMaxSize().padding(start = 48.dp * u, end = 48.dp * u, bottom = 120.dp * u),
        verticalArrangement = Arrangement.Bottom,
    ) {
        Column(
            Modifier.fillMaxWidth(0.62f).background(t.panel.copy(alpha = .96f), RoundedCornerShape(8.dp))
                .border(2.dp, t.frame, RoundedCornerShape(8.dp)).padding(14.dp * u),
        ) {
            Text("Subtitles and audio", color = t.txt, fontSize = (17 * u).sp, fontWeight = FontWeight.Bold)
            Row(Modifier.padding(top = 8.dp * u), horizontalArrangement = Arrangement.spacedBy(24.dp * u)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp * u)) {
                    Text("SUBTITLES", color = t.accent, fontSize = (11 * u).sp, fontWeight = FontWeight.Bold)
                    rows.subs.forEachIndexed { i, s ->
                        TrackCell(s.label, rows.col == 0 && rows.at == i, t, u)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp * u)) {
                    Text("AUDIO", color = t.accent, fontSize = (11 * u).sp, fontWeight = FontWeight.Bold)
                    if (rows.audio.isEmpty()) Text("No audio streams are listed", color = t.dim, fontSize = (12 * u).sp)
                    rows.audio.forEachIndexed { i, a ->
                        TrackCell(a.label, rows.col == 1 && rows.at == i, t, u)
                    }
                }
            }
            Text("◀ ▶  column  ·  ▲ ▼  choose  ·  OK  take  ·  Back  close", color = t.dim, fontSize = (10.5f * u).sp, modifier = Modifier.padding(top = 8.dp * u))
        }
    }
}

@Composable
private fun TrackCell(label: String, on: Boolean, t: WbtvTheme, u: Float) {
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(4.dp)).background(if (on) t.sel else Color.Transparent)
            .border(if (on) 2.dp else 1.dp, if (on) t.selLine else t.dim.copy(alpha = .45f), RoundedCornerShape(4.dp))
            .padding(horizontal = 8.dp * u, vertical = 3.dp * u),
    ) {
        Text(label, color = if (on) t.selTxt else t.txt, fontSize = (12.5f * u).sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ------------------------------------------------------------------ settings

@Composable
private fun TvButton(
    text: String, on: Boolean, t: WbtvTheme, u: Float, modifier: Modifier = Modifier,
    container: Color = if (on) t.sel else t.cell, content: Color = if (on) t.selTxt else t.txt, marked: Boolean = false, onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(10.dp)
    Button(
        onClick = onClick, shape = shape,
        modifier = modifier.onFocusChanged { focused = it.isFocused }
            .then(if (focused) Modifier.border(3.dp, Color.White, shape) else if (marked) Modifier.border(3.dp, t.sel, shape) else Modifier),
        colors = ButtonDefaults.buttonColors(containerColor = container, contentColor = content),
    ) { Text(text, fontSize = (13 * u).sp) }
}

@Composable
private fun SettingsScreen(vm: AppVm, t: WbtvTheme, u: Float) {
    val first = vm.firstRun
    // A prompt that cannot be left is the nag the owner reported: Back always leaves it, and a viewer
    // who skips the address gets the guide and the Settings chip when they want one.
    BackHandler { vm.showSettings = false }
    val initialFocus = remember { FocusRequester() }
    var address by remember { mutableStateOf(vm.server) }
    var pin by remember { mutableStateOf("") }
    var accessKey by remember { mutableStateOf(vm.api.key) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(250); runCatching { initialFocus.requestFocus() } } // don't let the text field grab focus (and pop the on-screen keyboard)

    fun onOff(b: Boolean?) = when (b) { true -> "ON"; false -> "OFF"; null -> "…" }

    Box(Modifier.fillMaxSize().background(t.panel)) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 56.dp * u, vertical = 22.dp * u),
            verticalArrangement = Arrangement.spacedBy(8.dp * u),
        ) {
            // Close sits at the top-LEFT so that pressing Down always lands on the first theme button
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp * u)) {
                TvButton("✕  Close", false, t, u, if (!first) Modifier.focusRequester(initialFocus) else Modifier) { vm.showSettings = false }
                Text(if (first) "Welcome to Videodyne" else "Settings", color = t.txt, fontSize = (26 * u).sp, fontWeight = FontWeight.Bold)
            }

            if (vm.server.isNotBlank()) {
                Heading("Appearance", t, u)
                Themes.chunked(5).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u)) {
                        for (th in row) TvButton(th.label, false, t, u, container = th.cell, content = th.txt, marked = th.id == t.id) { vm.setTheme(th.id) }
                    }
                }

                Heading("Behaviour", t, u)
                TvButton("Go fullscreen when selecting a programme:  ${onOff(vm.autoFullscreen)}", vm.autoFullscreen, t, u) { vm.updateAutoFullscreen(!vm.autoFullscreen) }

                Heading("Server  (these change Videodyne itself, for every screen)", t, u)
                if (vm.serverSettings == null) {
                    Text(vm.settingsNote ?: "Loading the server's settings…", color = t.dim, fontSize = (13 * u).sp)
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u)) {
                        val ads = vm.serverBool("adsEnabled")
                        TvButton("Ad breaks:  ${onOff(ads)}", ads == true, t, u) { vm.setServerSetting("adsEnabled", ads != true) }
                        val promos = vm.serverBool("promosEnabled")
                        TvButton("\"Coming up next\" announcements:  ${onOff(promos)}", promos == true, t, u) { vm.setServerSetting("promosEnabled", promos != true) }
                        val scan = vm.serverBool("autoScan")
                        TvButton("Automatic rescans:  ${onOff(scan)}", scan == true, t, u) { vm.setServerSetting("autoScan", scan != true) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u), verticalAlignment = Alignment.CenterVertically) {
                        Text("Pause / rewind buffer:", color = t.dim, fontSize = (13 * u).sp)
                        val cur = vm.serverInt("pauseBufferMinutes")
                        for ((label, mins) in listOf("Off" to 0, "5 min" to 5, "10 min" to 10, "20 min" to 20)) {
                            TvButton(label, cur == mins, t, u) { vm.setServerSetting("pauseBufferMinutes", mins) }
                        }
                        TvButton("Scan library now", false, t, u) { vm.scanNow() }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u)) {
                        val bug = vm.serverBool("channelBug")
                        TvButton("Channel logo:  ${onOff(bug)}", bug == true, t, u) { vm.setServerSetting("channelBug", bug != true) }
                        val idents = vm.serverBool("identsEnabled")
                        TvButton("Station idents:  ${onOff(idents)}", idents == true, t, u) { vm.setServerSetting("identsEnabled", idents != true) }
                        val off = vm.serverBool("signOffEnabled")
                        TvButton("Closedown overnight:  ${onOff(off)}", off == true, t, u) { vm.setServerSetting("signOffEnabled", off != true) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u)) {
                        val day = vm.serverBool("autoDaypart")
                        TvButton("Schedule by time of day:  ${onOff(day)}", day == true, t, u) { vm.setServerSetting("autoDaypart", day != true) }
                        val era = vm.serverBool("eraAds")
                        TvButton("Match ads to the era:  ${onOff(era)}", era == true, t, u) { vm.setServerSetting("eraAds", era != true) }
                    }
                    // the two Channel assignment settings Setup plans by: each row writes its one key, and the
                    // guide is read again because both decide which channel a title lands on
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u), verticalAlignment = Alignment.CenterVertically) {
                        Text("A title that fits several channels:", color = t.dim, fontSize = (13 * u).sp)
                        val overlap = Assignments.current(vm.serverText("channelOverlap"), Assignments.overlap)
                        for ((value, label) in Assignments.overlap) {
                            TvButton(label, overlap == value, t, u) { vm.setServerSetting("channelOverlap", value) }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u), verticalAlignment = Alignment.CenterVertically) {
                        Text("The same title in two libraries:", color = t.dim, fontSize = (13 * u).sp)
                        val dup = Assignments.current(vm.serverText("duplicateItems"), Assignments.duplicates)
                        for ((value, label) in Assignments.duplicates) {
                            TvButton(label, dup == value, t, u) { vm.setServerSetting("duplicateItems", value) }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u), verticalAlignment = Alignment.CenterVertically) {
                        Text("Stream size:", color = t.dim, fontSize = (13 * u).sp)
                        val size = vm.serverInt("streamHeight")
                        for ((label, h) in listOf("720p" to 720, "576p (lighter)" to 576, "480p (lightest)" to 480)) {
                            TvButton(label, size == h, t, u) { vm.setServerSetting("streamHeight", h) }
                        }
                    }
                    // burned into the picture at encode time, so this is the whole server and it applies from
                    // the next programme - the same setting the web UI's C key flips (docs/SETTINGS.md)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u), verticalAlignment = Alignment.CenterVertically) {
                        Text("Subtitles, next programme:", color = t.dim, fontSize = (13 * u).sp)
                        val mode = vm.serverText("subtitleMode").orEmpty()
                        for ((label, m) in listOf("Off" to "off", "Foreign speech" to "foreign", "Always" to "always")) {
                            TvButton(label, mode == m, t, u) { vm.setServerSetting("subtitleMode", m) }
                        }
                    }
                    vm.settingsNote?.let { Text(it, color = t.accent, fontSize = (12 * u).sp) }
                }
            }

            Heading(if (first) "Address of your Videodyne server" else "Connection", t, u)
            // the same line the phone app shows: a connection that worked says so, and a saved address that
            // has never answered says nothing
            Pairing.notice(null, vm.connected)?.let { said ->
                Text("✓ $said", color = t.sel, fontSize = (13 * u).sp, fontWeight = FontWeight.Bold)
            }
            OutlinedTextField(value = address, onValueChange = { address = it; error = null }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("192.168.1.110:8420") })
            // The PIN is the whole of the setup for anyone who did not build the server: eight characters off
            // its own screen, spent once. The key below is only for a device handed one by hand.
            Text("PIN from the server's screen (Setup ▸ Access ▸ Pair a device)", color = t.dim, fontSize = (12 * u).sp)
            OutlinedTextField(value = pin, onValueChange = { pin = it; error = null }, singleLine = true, modifier = Modifier.fillMaxWidth())
            error?.let { Text(it, color = Color(0xFFFF8A8A), fontSize = (13 * u).sp) }
            TvButton(if (busy) "Pairing…" else "Pair this device", false, t, u, if (first) Modifier.focusRequester(initialFocus) else Modifier) {
                busy = true; vm.pairWithPin(address, pin) { e -> busy = false; error = e }
            }
            Text("Access key (only if you set a password on the server and it was given to you by hand)", color = t.dim, fontSize = (12 * u).sp)
            OutlinedTextField(value = accessKey, onValueChange = { accessKey = it; error = null }, singleLine = true, modifier = Modifier.fillMaxWidth())
            TvButton(if (busy) "Connecting…" else if (first) "Connect with a key" else "Connect to this address", false, t, u) {
                busy = true; vm.connect(address, accessKey) { e -> busy = false; error = e }
            }
            if (!first) Text("Tip: press Menu any time to open this screen, or move up from the top channel in the guide.", color = t.dim, fontSize = (12 * u).sp)
        }
    }
}

@Composable
private fun Heading(text: String, t: WbtvTheme, u: Float) {
    Text(text, color = t.accent, fontSize = (15 * u).sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp * u))
}
