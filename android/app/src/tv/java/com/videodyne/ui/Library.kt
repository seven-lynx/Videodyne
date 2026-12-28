package com.videodyne.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.videodyne.AppVm
import com.videodyne.CatalogueRow
import com.videodyne.Episode
import com.videodyne.InfoAction
import com.videodyne.InfoActions
import com.videodyne.LibItem
import com.videodyne.LibKeys
import com.videodyne.LibView
import com.videodyne.OdNav
import com.videodyne.Rail
import com.videodyne.ShowPage
import com.videodyne.VodRules
import com.videodyne.WbtvTheme

/*
 * The library, on a television.
 *
 * This is the guide's other mode (plan OND): films and series browsed beside the schedule rather than in
 * it, so nothing here tunes a channel and no channel appears in any list. The web draws the same pages from
 * `public/ondemand.js`; a screen is a stack of rails, a rail's See all is a grid, and a tile opens one film
 * or one series. Keys are routed by `AppVm.onKey`, so nothing here is focusable: `vm.libCursor` and
 * `vm.libAction` are the selection, drawn the way the guide draws its own.
 */

/** The library's one screen: which of its pages is up. */
@Composable
fun Library(vm: AppVm, t: WbtvTheme, u: Float, modifier: Modifier) {
    when (vm.libView) {
        LibView.GRID -> LibGrid(vm, t, u, modifier)
        LibView.DETAIL -> LibDetail(vm, t, u, modifier)
        LibView.SERIES -> LibSeries(vm, t, u, modifier)
        LibView.RAILS -> LibRails(vm, t, u, modifier)
    }
}

/**
 * The guide's header, describing the poster under the cursor instead of the programme that was on before
 * (the web's `odInfoPanel`). It replaces the schedule's body rather than sitting beside it, because a header
 * naming a title the viewer is not looking at is the one thing it must never do.
 */
@Composable
fun LibraryHeader(vm: AppVm, t: WbtvTheme, u: Float, pvW: Float, modifier: Modifier) {
    val item = if (vm.libView == LibView.DETAIL || vm.libView == LibView.SERIES) vm.libDetail
    else vm.libTile()?.let { LibItem.of(it, null) }
    val side = (pvW + 24f * u + 8f * u).dp
    val startPad = if (t.previewRight) 20.dp * u else side
    val endPad = if (t.previewRight) side else 20.dp * u
    Box(modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(t.top1, t.top2)))) {
        Row(
            Modifier.fillMaxSize().padding(start = startPad, end = endPad, top = 12.dp * u, bottom = 8.dp * u),
            horizontalArrangement = Arrangement.spacedBy(14.dp * u),
        ) {
            if (item == null) {
                Text(OdNav.screenLabel(vm.libScreen), color = t.txt, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold)
            } else {
                Poster(vm, t, u, item.posterId, 100f)
                Column(Modifier.weight(1f)) {
                    Text(item.title, color = t.txt, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(metaLine(item), color = t.accent, fontSize = (13 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Spacer(Modifier.height(3.dp * u))
                    Text(item.plot.ifBlank { vm.libHeroPlot }, color = t.txt, fontSize = (13 * u).sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    if (item.cast.isNotEmpty()) {
                        Text("Starring: " + item.cast.take(5).joinToString(), color = t.dim, fontSize = (11 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
        if (!t.previewRight) {
            Text(
                OdNav.scopeTitle(vm.libScope), color = t.sel, fontSize = (13 * u).sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.align(Alignment.TopEnd).padding(14.dp * u),
            )
        }
    }
}

/** One film or series as its page describes it: `S1E4 · Severance · 2022 · TV-MA · 48 min · ★ 8.7`. */
private fun metaLine(item: LibItem): String {
    val bits = ArrayList<String>()
    bits.add(item.where)
    if (item.sub.isNotBlank()) bits.add(item.sub)
    item.year?.let { bits.add(it.toString()) }
    item.mpaa?.takeIf { it.isNotBlank() }?.let { bits.add(it) }
    if (item.runtime > 0) bits.add("${Math.round(item.runtime / 60.0)} min")
    item.rating?.let { bits.add("★ " + String.format("%.1f", it)) }
    if (item.kind == "series" && item.episodes > 0) bits.add("${item.episodes} episodes")
    return bits.joinToString("  ·  ")
}

/** The three screens, drawn as tabs, with the keys that step them named beside them. */
@Composable
private fun Tabs(vm: AppVm, t: WbtvTheme, u: Float) {
    Row(
        Modifier.fillMaxWidth().height((30f * u).dp).background(t.panel).padding(horizontal = 12.dp * u),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp * u),
    ) {
        for (id in OdNav.screens) {
            val on = vm.libScreen == id
            Box(
                Modifier.clip(RoundedCornerShape(50)).background(if (on) t.sel else Color.Transparent)
                    .border(if (on) 2.dp else 1.dp, if (on) t.sel else t.dim.copy(alpha = .6f), RoundedCornerShape(50))
                    .padding(horizontal = 12.dp * u, vertical = 2.dp * u),
            ) {
                Text(OdNav.screenLabel(id), color = if (on) t.selTxt else t.dim, fontSize = (12.5f * u).sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal)
            }
        }
        Spacer(Modifier.weight(1f))
        Text("◀ ▶  rewind / skip change screen  ·  INFO  see all  ·  Back  guide", color = t.dim, fontSize = (11 * u).sp)
    }
}

/** A screen of rails: the hero, then one shelf per row the server composed. */
@Composable
private fun LibRails(vm: AppVm, t: WbtvTheme, u: Float, modifier: Modifier) {
    Column(modifier.fillMaxWidth().background(t.bg)) {
        Tabs(vm, t, u)
        val hero = vm.libHero()
        when {
            // a shelf from this device draws whether or not the server answered: that is what keeping a film is for
            vm.libRows.isNotEmpty() -> {
                val listState = rememberLazyListState()
                val row = vm.libCursor.row
                LaunchedEffect(row, vm.libRows.size) {
                    val at = if (row == OdNav.HERO) 0 else row + (if (hero != null) 1 else 0)
                    listState.followCursor(at, vm.libRows.size + (if (hero != null) 1 else 0), vm.keyHeld)
                }
                LazyColumn(state = listState, modifier = Modifier.fillMaxSize()) {
                    if (hero != null) item("hero") { Hero(vm, t, u, hero.first, hero.second, lit = row == OdNav.HERO) }
                    itemsIndexed(vm.libRows, key = { i, rail -> LibKeys.rail(i, rail.id) }) { i, rail -> RailRow(vm, t, u, rail, i) }
                    // with a shelf drawn, an unreachable server is one line under it rather than the whole screen
                    vm.libError?.let { why ->
                        item("why") { Text(why, color = t.dim, fontSize = (11 * u).sp, modifier = Modifier.padding(12.dp * u)) }
                    }
                    item("foot") { Spacer(Modifier.height(12.dp * u)) }
                }
            }
            vm.libError != null -> Message(vm.libError.orEmpty(), t, u)
            vm.libLoading -> Message("Reading the library…", t, u)
            else -> Message("Nothing to show: add a library in Setup, and the shelves fill in as the scan finds titles.", t, u)
        }
    }
}

/**
 * The billboard: the poster beside what it is, a line of plot, and its two buttons - resume (or play) and
 * more info. It is drawn only where the screen has one, which is where Continue watching, Recently added or
 * Recently released put a title that carries art.
 */
@Composable
private fun Hero(vm: AppVm, t: WbtvTheme, u: Float, rail: Rail, item: CatalogueRow, lit: Boolean) {
    Row(
        Modifier.fillMaxWidth().height((118f * u).dp).padding(horizontal = 12.dp * u, vertical = 6.dp * u)
            .clip(RoundedCornerShape(4.dp)).background(Brush.horizontalGradient(listOf(t.cell2, t.bg)))
            .then(if (lit) Modifier.border(2.dp, t.selLine, RoundedCornerShape(4.dp)) else Modifier)
            .padding(10.dp * u),
        horizontalArrangement = Arrangement.spacedBy(12.dp * u),
    ) {
        Poster(vm, t, u, item.posterId, 150f)
        Column(Modifier.weight(1f)) {
            Text(rail.title.uppercase(), color = t.accent, fontSize = (11 * u).sp, fontWeight = FontWeight.Bold)
            Text(item.title, color = t.txt, fontSize = (20 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(vm.libHeroPlot.ifBlank { item.year?.toString().orEmpty() }, color = t.dim, fontSize = (12 * u).sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(6.dp * u))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp * u)) {
                Chip("▶  " + OdNav.heroPlayLabel(item), lit && vm.libCursor.tile == 0, t, u)
                Chip("More info", lit && vm.libCursor.tile == 1, t, u)
            }
        }
    }
}

/** One shelf: its title, its page of posters, and what INFO opens for it. */
@Composable
private fun RailRow(vm: AppVm, t: WbtvTheme, u: Float, rail: Rail, index: Int) {
    val on = vm.libCursor.row == index
    // The tile is only this shelf's business while the shelf is the focused one: keying the effect on the whole
    // cursor made every visible rail cancel and relaunch its scroll on every cursor change.
    val tile = if (on) vm.libCursor.tile else 0
    val state = rememberLazyListState()
    LaunchedEffect(on, index, tile, rail.items.size) {
        if (on && rail.items.isNotEmpty()) state.followCursor(tile.coerceIn(0, rail.items.size - 1), rail.items.size, vm.keyHeld)
    }
    Column(Modifier.fillMaxWidth().padding(top = 6.dp * u)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp * u), verticalAlignment = Alignment.CenterVertically) {
            Text(rail.title, color = if (on) t.sel else t.txt, fontSize = (14 * u).sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(10.dp * u))
            Text(if (on) "INFO  see all" else "${rail.items.size} titles", color = t.dim, fontSize = (10.5f * u).sp)
        }
        LazyRow(state = state, horizontalArrangement = Arrangement.spacedBy(8.dp * u), modifier = Modifier.fillMaxWidth()) {
            itemsIndexed(rail.items, key = { _, row -> LibKeys.tile(row) }) { i, row -> Tile(vm, t, u, row, selected = on && vm.libCursor.tile == i) }
        }
    }
}

/** One poster: the art, the title, what it is, and the bar that says how much of it has been watched. */
@Composable
private fun Tile(vm: AppVm, t: WbtvTheme, u: Float, row: CatalogueRow, selected: Boolean) {
    Column(
        Modifier.width((112f * u).dp).padding(vertical = 2.dp * u)
            .then(if (selected) Modifier.border(2.dp, t.selLine, RoundedCornerShape(4.dp)).background(t.cell2, RoundedCornerShape(4.dp)) else Modifier)
            .padding(4.dp * u),
    ) {
        Poster(vm, t, u, row.posterId, 0f, fixedWidth = true)
        Text(
            row.title, color = if (selected) t.sel else t.txt, fontSize = (11.5f * u).sp, fontWeight = FontWeight.Bold,
            maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp * u),
        )
        Text(tileSub(row), color = t.dim, fontSize = (10 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        val at = row.position ?: 0.0
        if (at > 0) Bar(VodRules.fraction(at, row.duration ?: row.runtime.toDouble()), t, u)
    }
}

/** The second line under a tile: an episode says which one and what it belongs to, a series counts its episodes. */
private fun tileSub(row: CatalogueRow): String {
    if (row.note.isNotEmpty()) return row.note // a kept film says its size; a transfer, how much has arrived
    if (row.kind == "series") return "${row.episodes} episode" + (if (row.episodes == 1) "" else "s")
    val bits = ArrayList<String>()
    if (row.kind == "episode") {
        val where = listOfNotNull(row.showTitle?.takeIf { it.isNotBlank() }, if (row.season != null) "S${row.season}E${row.episode ?: 0}" else null)
        if (where.isNotEmpty()) bits.add(where.joinToString(" · "))
    }
    row.year?.let { bits.add(it.toString()) }
    if (row.runtime > 0) bits.add("${Math.round(row.runtime / 60.0)} min")
    return bits.joinToString(" · ")
}

/** The thin bar under a poster that says how much of it has been watched. */
@Composable
private fun Bar(fraction: Double, t: WbtvTheme, u: Float) {
    Box(Modifier.fillMaxWidth().height((3f * u).dp).clip(RoundedCornerShape(50)).background(t.dim.copy(alpha = .35f))) {
        Box(Modifier.fillMaxWidth(fraction.coerceIn(0.0, 1.0).toFloat()).fillMaxHeight().background(t.accent))
    }
}

/** A poster at 2:3, or the box a poster would fill when the title carries no art (`posterId` is null). */
@Composable
private fun Poster(vm: AppVm, t: WbtvTheme, u: Float, posterId: Int?, fillHeight: Float, fixedWidth: Boolean = false) {
    val box = when {
        fixedWidth -> Modifier.fillMaxWidth().height((150f * u).dp)
        fillHeight > 0f -> Modifier.fillMaxHeight().width((fillHeight * u * 2f / 3f).dp)
        else -> Modifier.size((70f * u).dp, (105f * u).dp)
    }
    Box(box.clip(RoundedCornerShape(3.dp)).background(Color.Black).border(1.dp, t.frame.copy(alpha = .6f), RoundedCornerShape(3.dp))) {
        if (posterId != null && posterId > 0) {
            AsyncImage(
                // a kept film draws the poster saved beside it, so the shelf does not need the server at all
                model = remember(vm.downloads, posterId) { vm.artFor(posterId) }, contentDescription = null,
                contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

/** A button the D-pad walks: drawn, never focused, because `AppVm` owns every key. */
@Composable
private fun Chip(text: String, on: Boolean, t: WbtvTheme, u: Float) {
    Box(
        Modifier.clip(RoundedCornerShape(50)).background(if (on) t.sel else t.cell)
            .border(if (on) 2.dp else 1.dp, if (on) t.selLine else t.dim.copy(alpha = .6f), RoundedCornerShape(50))
            .padding(horizontal = 12.dp * u, vertical = 4.dp * u),
    ) {
        Text(text, color = if (on) t.selTxt else t.txt, fontSize = (12.5f * u).sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal)
    }
}

/** A sentence in the middle of the screen: loading, an error, or a library with nothing in it. */
@Composable
private fun Message(text: String, t: WbtvTheme, u: Float) {
    Box(Modifier.fillMaxSize(), Alignment.Center) {
        Text(text, color = t.dim, fontSize = (15 * u).sp, modifier = Modifier.padding(24.dp * u))
    }
}

/** The grid behind a rail's See all: its chips on top, then whole lines of posters. */
@Composable
private fun LibGrid(vm: AppVm, t: WbtvTheme, u: Float, modifier: Modifier) {
    Column(modifier.fillMaxWidth().background(t.bg)) {
        val chips = vm.libChips()
        val chipState = rememberLazyListState()
        LaunchedEffect(vm.libChip, chips.size) {
            chipState.followCursor(vm.libChip, chips.size, vm.keyHeld)
        }
        Row(
            Modifier.fillMaxWidth().height((30f * u).dp).background(t.panel).padding(horizontal = 12.dp * u),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LazyRow(state = chipState, horizontalArrangement = Arrangement.spacedBy(6.dp * u), modifier = Modifier.weight(1f)) {
                itemsIndexed(chips) { i, c ->
                    Box(Modifier.padding(vertical = 2.dp * u)) { Chip(c.label, c.on || (vm.libChipZone && vm.libChip == i), t, u) }
                }
            }
            Text("  Up  chips  ·  INFO  filters", color = t.dim, fontSize = (10.5f * u).sp)
        }
        when {
            vm.libSearch -> SearchPanel(vm, t, u)
            vm.libError != null -> Message(vm.libError.orEmpty(), t, u)
            vm.libItems.isEmpty() -> Message(
                when {
                    vm.libLoading -> "Reading the library…"
                    vm.libQ.isNotBlank() -> OdNav.noMatches(vm.libQ)
                    else -> "Nothing to show: clear a chip, or add a library in Setup."
                }, t, u,
            )
            else -> {
                val lines = vm.libItems.chunked(OdNav.COLS)
                val state = rememberLazyListState()
                LaunchedEffect(vm.libCursor.tile) { state.followCursor(vm.libCursor.tile / OdNav.COLS, lines.size, vm.keyHeld) }
                LazyColumn(state = state, modifier = Modifier.fillMaxSize()) {
                    itemsIndexed(lines) { li, line ->
                        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp * u), horizontalArrangement = Arrangement.spacedBy(8.dp * u)) {
                            line.forEachIndexed { ci, row ->
                                val at = li * OdNav.COLS + ci
                                Tile(vm, t, u, row, selected = !vm.libChipZone && vm.libCursor.tile == at)
                            }
                        }
                    }
                    item("foot") { Spacer(Modifier.height(12.dp * u)) }
                }
            }
        }
    }
}

/**
 * The search pad: the term as it is being typed, and one cell per key a D-pad can reach (`OdNav.padRows`).
 * It replaces the grid rather than sitting over it, so no tile is a target while a letter is.
 */
@Composable
private fun SearchPanel(vm: AppVm, t: WbtvTheme, u: Float) {
    Column(Modifier.fillMaxSize().padding(horizontal = 24.dp * u, vertical = 10.dp * u)) {
        Text("Search the library", color = t.accent, fontSize = (13 * u).sp, fontWeight = FontWeight.Bold)
        Text(
            if (vm.libTerm.isEmpty()) "Type with the arrows, then choose Search" else vm.libTerm,
            color = if (vm.libTerm.isEmpty()) t.dim else t.txt, fontSize = (24 * u).sp, fontWeight = FontWeight.Bold,
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(vertical = 6.dp * u),
        )
        Spacer(Modifier.height(4.dp * u))
        OdNav.padRows.forEachIndexed { r, row ->
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp * u), modifier = Modifier.padding(bottom = 4.dp * u)) {
                row.forEachIndexed { c, key ->
                    val on = vm.libPad.row == r && vm.libPad.col == c
                    Box(
                        Modifier.width((if (key.length == 1) 40f else 74f) .dp * u).height((32f * u).dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(if (on) t.sel else t.cell)
                            .border(if (on) 2.dp else 1.dp, if (on) t.selLine else t.dim.copy(alpha = .6f), RoundedCornerShape(4.dp)),
                        Alignment.Center,
                    ) {
                        Text(
                            if (key.length == 1) key.uppercase() else key, color = if (on) t.selTxt else t.txt,
                            fontSize = (14 * u).sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
                        )
                    }
                }
            }
        }
        Text("OK  type  ·  Back  back to the grid", color = t.dim, fontSize = (11 * u).sp, modifier = Modifier.padding(top = 4.dp * u))
    }
}

/** One film or one episode, with the actions the server has already agreed to. */
@Composable
private fun LibDetail(vm: AppVm, t: WbtvTheme, u: Float, modifier: Modifier) {    Column(modifier.fillMaxWidth().background(t.bg).padding(horizontal = 16.dp * u, vertical = 8.dp * u)) {
        val item = vm.libDetail
        if (item == null) {
            Message(if (vm.libLoading) "Reading…" else "Nothing here to read", t, u)
            return@Column
        }
        Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp * u)) {
            Poster(vm, t, u, item.posterId, 170f)
            Column(Modifier.weight(1f)) {
                Text(item.title, color = t.txt, fontSize = (22 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(metaLine(item), color = t.accent, fontSize = (13 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    item.plot.ifBlank { "No description for this one." }, color = t.txt, fontSize = (12.5f * u).sp,
                    maxLines = 7, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp * u),
                )
                if (item.cast.isNotEmpty()) {
                    Text(
                        "Starring: " + item.cast.take(6).joinToString(), color = t.dim, fontSize = (11 * u).sp,
                        maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp * u),
                    )
                }
                if (item.studios.isNotEmpty()) {
                    Text("Studio: " + item.studios.joinToString(), color = t.dim, fontSize = (11 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().padding(top = 6.dp * u),
            horizontalArrangement = Arrangement.spacedBy(8.dp * u),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (vm.libActions.isEmpty()) {
                Text(if (vm.libLoading) "…" else "A channel airs this one - watch it there.", color = t.dim, fontSize = (12 * u).sp)
            }
            vm.libActions.forEachIndexed { i, action ->
                val label = if (action == InfoAction.RESUME) InfoActions.resumeLabel(vm.libPlace, vm.libVerdict) else action.label
                Chip(label, vm.libAction == i, t, u)
            }
        }
        Text("Back  one page back  ·  OK  choose  ·  ← →  move", color = t.dim, fontSize = (10.5f * u).sp, modifier = Modifier.padding(top = 4.dp * u))
    }
}

/** One series: its own poster and plot, then a row per episode in season order. */
@Composable
private fun LibSeries(vm: AppVm, t: WbtvTheme, u: Float, modifier: Modifier) {
    val show = vm.libSeries
    Column(modifier.fillMaxWidth().background(t.bg).padding(horizontal = 12.dp * u)) {
        if (show == null) {
            Message(if (vm.libLoading) "Reading…" else "That series could not be read", t, u)
            return@Column
        }
        val eps = OdNav.flatEpisodes(show)
        val state = rememberLazyListState()
        // the list carries the series head as item 0, so an episode's place is its index plus one
        LaunchedEffect(vm.libEp) { state.followCursor(vm.libEp + 1, eps.size + 1, vm.keyHeld) }
        LazyColumn(state = state, modifier = Modifier.fillMaxSize()) {
            item("head") { SeriesHead(vm, t, u, show) }
            itemsIndexed(eps) { i, e ->
                Column {
                    if (i == 0 || eps.getOrNull(i - 1)?.season != e.season) {
                        Text(
                            "Season ${e.season ?: 1}", color = t.accent, fontSize = (13 * u).sp, fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(top = 8.dp * u, bottom = 2.dp * u),
                        )
                    }
                    EpisodeRow(t, u, e, selected = vm.libEp == i)
                }
            }
            item("foot") { Spacer(Modifier.height(12.dp * u)) }
        }
    }
}

/** The head of a series page: its poster, its title, its certificate and how many episodes it holds. */
@Composable
private fun SeriesHead(vm: AppVm, t: WbtvTheme, u: Float, show: ShowPage) {
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp * u), horizontalArrangement = Arrangement.spacedBy(12.dp * u)) {
        Poster(vm, t, u, show.posterId, 110f)
        Column(Modifier.weight(1f)) {
            Text(show.title, color = t.txt, fontSize = (20 * u).sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val bits = listOfNotNull(show.year?.toString(), show.mpaa?.takeIf { it.isNotBlank() }, "${show.episodes} episodes").joinToString("  ·  ")
            Text(bits, color = t.accent, fontSize = (12 * u).sp)
            Text(show.plot, color = t.txt, fontSize = (12 * u).sp, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp * u))
        }
    }
}

/** One episode of a series page: its number, its title, and how long it runs. */
@Composable
private fun EpisodeRow(t: WbtvTheme, u: Float, e: Episode, selected: Boolean) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 1.dp * u).clip(RoundedCornerShape(3.dp))
            .background(if (selected) t.sel else Color.Transparent).padding(horizontal = 8.dp * u, vertical = 4.dp * u),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            (e.episode ?: 0).toString().padStart(2, '0'), color = if (selected) t.selTxt else t.accent,
            fontSize = (12 * u).sp, fontWeight = FontWeight.Bold, modifier = Modifier.width((26 * u).dp),
        )
        Text(
            e.title, color = if (selected) t.selTxt else t.txt, fontSize = (12.5f * u).sp,
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
        )
        if (e.runtime > 0) {
            Text("${Math.round(e.runtime / 60.0)} min", color = if (selected) t.selTxt else t.dim, fontSize = (10.5f * u).sp)
        }
    }
}
