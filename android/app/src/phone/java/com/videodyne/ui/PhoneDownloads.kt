package com.videodyne.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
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
import com.videodyne.Download
import com.videodyne.DownloadMath
import com.videodyne.WbtvTheme

/*
 * What this device keeps, on a phone (`58-anod/a6`).
 *
 * The one screen in the app that asks the server for nothing: every row is a file on this device and a
 * poster saved beside it, so it draws with the server off, out of reach, or out of on-demand sessions -
 * which is what keeping a film is for. A tap plays it; the row also says what it costs in storage, how
 * much of it has arrived while it is still arriving, and the sentence a refusal left if it was refused.
 */

/** The kept films, newest first, with the room left under them. */
@Composable
fun DownloadsList(vm: AppVm, t: WbtvTheme, modifier: Modifier) {
    val rows = vm.downloads
    if (rows.isEmpty()) {
        Column(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 24.dp)) {
            Text("Nothing kept yet", color = t.txt, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Text(
                "Open a film in the library, hold its tile for its sheet and tap Download: it is then on " +
                    "this device and plays with the server off.",
                color = t.dim, fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp),
            )
        }
        return
    }
    // one read of the volume per change to the list, not one per frame
    val free = remember(rows) { vm.downloadFree() }
    LazyColumn(modifier.fillMaxWidth()) {
        item {
            Text(
                "${rows.count { it.kept }} on this device  ·  ${DownloadMath.sizeText(free)} free",
                color = t.dim, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
            )
        }
        items(rows, key = { it.item }) { d -> DownloadRow(vm, t, d) }
    }
}

/**
 * One kept film: its poster off the disk, what it is called, and the two numbers that say where it stands.
 *
 * The line under the title is the one thing worth knowing about the row - `Size · kept on this device`
 * when it is here, the bytes that have arrived when it is not, and the refusal's own sentence when one
 * stopped it - because a phone has no toast to carry a failure and the tab is where it is read.
 */
@Composable
private fun DownloadRow(vm: AppVm, t: WbtvTheme, d: Download) {
    val bytes = vm.downloadBytes(d)
    val poster = remember(d.poster) { vm.store.posterOf(d) }
    val refused = !d.kept && d.note.isNotEmpty()
    Row(
        Modifier.fillMaxWidth().clickable { if (d.kept) vm.playDownload(d) else vm.openDownloads() }
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.width(54.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(4.dp)).background(t.panel),
        ) {
            // no poster asked for here: what was saved beside the film is what there is
            if (poster != null) {
                AsyncImage(
                    model = poster, contentDescription = null,
                    contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(),
                )
            }
        }
        Column(Modifier.weight(1f).padding(start = 12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(
                d.title, color = t.txt, fontSize = 14.sp, fontWeight = FontWeight.Bold,
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            val line = when {
                d.kept -> "${DownloadMath.sizeText(d.bytes)}  ·  kept on this device"
                refused -> d.note
                d.total > 0 -> "${DownloadMath.sizeText(bytes)} of ${DownloadMath.sizeText(d.total)}"
                else -> "${DownloadMath.sizeText(bytes)} so far"
            }
            Text(line, color = if (refused) t.accent else t.dim, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!d.kept && !refused) {
                // drawn the way the library's resume bar is: a fraction of the width, no material widget,
                // so the two bars on this app are one thing
                Box(
                    Modifier.fillMaxWidth().height(3.dp).padding(top = 2.dp)
                        .background(t.dim.copy(alpha = 0.45f)),
                ) {
                    Box(Modifier.fillMaxWidth(DownloadMath.progress(bytes, d.total)).fillMaxHeight().background(t.accent))
                }
            }
        }
        TextButton(onClick = { vm.removeDownload(d.item) }) {
            Text(if (d.kept) "Delete" else "Stop", color = t.dim, fontSize = 12.sp)
        }
    }
}
