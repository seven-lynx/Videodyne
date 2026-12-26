package com.videodyne.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.videodyne.AppVm
import com.videodyne.CatalogueRow
import com.videodyne.Episode
import com.videodyne.OdNav
import com.videodyne.Rail
import com.videodyne.WbtvTheme
import kotlin.math.roundToInt

/*
 * The library, on a phone.
 *
 * The television draws the same pages at ten feet (`tv/ui/Library.kt`), with a hero, a grid behind a rail's
 * See all and one focus ring. None of that helps a thumb: a phone stacks the screens' rails, a rail is one row
 * you flick sideways, and a series is a list of episodes. What both surfaces read is one state (`AppVm`) and
 * one sheet (`Sheet`), so a title that can be played here can be played there (`58-anod/a5`).
 */

/** One screen of the library: the shelves `/api/ondemand/rows` folds for it, stacked, over a search field. */
@Composable
fun LibraryRails(vm: AppVm, t: WbtvTheme, modifier: Modifier) {
    // the term narrows what is already drawn: a phone holds a column of rails and no grid for the catalog's
    // own `q` to narrow, so the field filters the shelves the server sent (`OdNav.shelves`)
    var term by remember { mutableStateOf("") }
    val rows = OdNav.shelves(vm.libRows, term)
    val err = vm.libError
    Column(modifier.fillMaxWidth()) {
        LibrarySearchField(term, t) { term = it }
        when {
            rows.isNotEmpty() -> LazyColumn(Modifier.fillMaxWidth().weight(1f)) {
                itemsIndexed(rows, key = { i, rail -> rail.id.ifEmpty { "rail$i" } }) { _, rail ->
                    LibraryRail(vm, t, rail)
                }
                item { Spacer(Modifier.height(24.dp)) }
            }
            // a term nobody carries is the sentence the web grid says, naming the term back
            term.isNotBlank() && !vm.libLoading && err == null ->
                LibraryEmpty(t, Modifier.weight(1f), OdNav.noMatches(term))
            vm.libLoading -> LibraryEmpty(t, Modifier.weight(1f), "Reading the library…")
            // a read that failed is the server's to explain, and its sentence is the one `Api.describe` wrote
            err != null -> LibraryEmpty(t, Modifier.weight(1f), err) { vm.openLibrary() }
            else -> LibraryEmpty(t, Modifier.weight(1f), "Nothing in the library yet — add one in the Videodyne web UI")
        }
    }
}

/**
 * The field over the rails: one line, a thumb's width, and **Clear** once there is something to clear.
 * It narrows what is on the screen rather than asking the server, because a phone draws the rails and no grid.
 */
@Composable
private fun LibrarySearchField(term: String, t: WbtvTheme, onTerm: (String) -> Unit) {
    OutlinedTextField(
        value = term, onValueChange = onTerm, singleLine = true,
        placeholder = { Text("Search the library", color = t.dim, fontSize = 13.sp) },
        trailingIcon = {
            if (term.isNotEmpty()) {
                Text(
                    "Clear", color = t.accent, fontSize = 12.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clickable { onTerm("") }.padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }
        },
        modifier = Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 2.dp),
    )
}

/** One shelf: its title, and its tiles as one row a thumb flicks. */
@Composable
private fun LibraryRail(vm: AppVm, t: WbtvTheme, rail: Rail) {
    Column(Modifier.fillMaxWidth().padding(top = 14.dp)) {
        Text(
            rail.title, color = t.txt, fontSize = 15.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 6.dp),
        )
        LazyRow(
            Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            itemsIndexed(rail.items, key = { _, row -> row.key.ifEmpty { "${row.kind}:${row.id}" } }) { _, row ->
                LibraryTile(vm, t, row)
            }
        }
    }
}

/**
 * One tile: the poster, the title, and how far into it the viewer is. A tap asks about it, and a series asks
 * for its page instead - the sheet is for a thing with a file behind it, and the view model makes that call.
 */
@Composable
private fun LibraryTile(vm: AppVm, t: WbtvTheme, row: CatalogueRow) {
    val poster = row.posterId ?: row.id
    Column(Modifier.width(104.dp).clickable { vm.openSheet(row) }) {
        Box(Modifier.width(104.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(5.dp)).background(t.cell)) {
            if (poster > 0) {
                AsyncImage(
                    model = remember(vm.api, poster) { vm.artRequest(poster) }, contentDescription = null,
                    contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(),
                )
            }
            // the bar the Continue watching rail is for: where the viewer stopped, in the file's own length
            val at = row.position ?: 0.0
            val dur = row.duration ?: row.runtime.toDouble()
            if (at > 0 && dur > 0) {
                Box(
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(3.dp)
                        .background(t.dim.copy(alpha = .45f)),
                ) { Box(Modifier.fillMaxWidth((at / dur).coerceIn(0.0, 1.0).toFloat()).fillMaxHeight().background(t.accent)) }
            }
        }
        Text(
            row.title, color = t.txt, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 4.dp),
        )
        Text(shelfSub(row), color = t.dim, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** What a tile says under its title: a count for a series, the episode for an episode, the year for a film. */
private fun shelfSub(row: CatalogueRow): String = when {
    row.kind == "series" && row.episodes > 0 -> "${row.episodes} episodes"
    row.season != null && row.episode != null -> "S${row.season}E${row.episode}"
    row.year != null -> row.year.toString()
    else -> ""
}

/** One series: its poster, its plot, and every season of episodes under it. */
@Composable
fun LibrarySeries(vm: AppVm, t: WbtvTheme, modifier: Modifier) {
    val show = vm.libSeries
    if (show == null) {
        // `openSeries` sets the page last, so an empty one here is a read that failed and left its sentence
        LibraryEmpty(t, modifier, vm.libError ?: "Cannot open that series") { vm.openLibrary() }
        return
    }
    val poster = show.posterId ?: show.id
    LazyColumn(modifier.fillMaxWidth()) {
        item {
            Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.width(96.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(5.dp)).background(t.cell)) {
                    if (poster > 0) {
                        AsyncImage(
                            model = remember(vm.api, poster) { vm.artRequest(poster) }, contentDescription = null,
                            contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(),
                        )
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        show.title, color = t.txt, fontSize = 17.sp, fontWeight = FontWeight.Bold,
                        maxLines = 3, overflow = TextOverflow.Ellipsis,
                    )
                    val meta = listOfNotNull(
                        show.year?.toString(),
                        show.mpaa?.ifBlank { null },
                        if (show.episodes > 0) "${show.episodes} episodes" else null,
                    ).joinToString("  ·  ")
                    if (meta.isNotBlank()) {
                        Text(meta, color = t.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 3.dp))
                    }
                    if (show.plot.isNotBlank()) {
                        Text(
                            show.plot, color = t.txt, fontSize = 12.5f.sp, maxLines = 5,
                            overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp),
                        )
                    }
                }
            }
        }
        for (season in show.seasons) {
            item(key = "season${season.season}") {
                Text(
                    if (season.season > 0) "Season ${season.season}" else "Episodes",
                    color = t.accent, fontSize = 12.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(start = 12.dp, top = 12.dp, bottom = 2.dp),
                )
            }
            itemsIndexed(season.episodes, key = { _, ep -> "episode${ep.id}" }) { _, ep -> EpisodeRow(vm, t, ep) }
        }
        item { Spacer(Modifier.height(24.dp)) }
    }
}

/** One episode: its number, its title, and where and how long it ran. A tap asks the sheet about it. */
@Composable
private fun EpisodeRow(vm: AppVm, t: WbtvTheme, ep: Episode) {
    Row(
        Modifier.fillMaxWidth().clickable { vm.openSheet(ep) }.padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "${ep.episode ?: ""}", color = t.accent, fontSize = 13.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.width(32.dp),
        )
        Column(Modifier.weight(1f)) {
            Text(ep.title, color = t.txt, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val sub = listOfNotNull(
                ep.aired.ifBlank { null },
                if (ep.runtime > 0) "${(ep.runtime / 60.0).roundToInt()} min" else null,
            ).joinToString("  ·  ")
            if (sub.isNotBlank()) {
                Text(sub, color = t.dim, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** A sentence where a shelf would be, and a way to ask the server again when the read is what failed. */
@Composable
private fun LibraryEmpty(t: WbtvTheme, modifier: Modifier, said: String, retry: (() -> Unit)? = null) {
    Column(
        modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(said, color = t.txt, fontSize = 14.sp)
        if (retry != null) {
            Spacer(Modifier.height(14.dp))
            Button(onClick = retry, colors = ButtonDefaults.buttonColors(containerColor = t.sel)) {
                Text("Try again", color = t.selTxt)
            }
        }
    }
}
