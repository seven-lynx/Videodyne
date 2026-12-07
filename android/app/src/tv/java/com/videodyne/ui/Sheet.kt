package com.videodyne.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.videodyne.AppVm
import com.videodyne.InfoAction
import com.videodyne.InfoActions
import com.videodyne.WbtvTheme
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/*
 * The sheet over the guide.
 *
 * A held OK, or the info key, asks about the programme under the cursor; the sheet answers with what the
 * item is and the actions the server has already agreed to (`InfoActions`). A Signature title, a file
 * outside its own shelf and a file deleted since the scan all answer 404 to `/vod/:id/verdict`, so those get
 * a sentence instead of a button that would fail. Keys stay in `AppVm.onKey`, so nothing here is focusable.
 */

private val sheetTime = SimpleDateFormat("HH:mm", Locale.getDefault())

@Composable
fun SheetOverlay(vm: AppVm, t: WbtvTheme, u: Float) {
    val s = vm.sheet ?: return
    val d = s.detail
    val p = s.programme
    val poster = d?.id ?: p.item
    Box(Modifier.fillMaxSize().background(Color(0xB3000000)), Alignment.Center) {
        Column(
            Modifier.fillMaxWidth(0.84f).heightIn(max = (430f * u).dp)
                .clip(RoundedCornerShape(6.dp)).background(t.panel).border(2.dp, t.frame, RoundedCornerShape(6.dp))
                .padding(14.dp * u),
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp * u)) {
                if (poster > 0) {
                    Box(Modifier.width((96f * u).dp).height((144f * u).dp).clip(RoundedCornerShape(3.dp)).background(Color.Black)) {
                        AsyncImage(
                            model = vm.artRequest(poster), contentDescription = null,
                            contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize(),
                        )
                    }
                }

                Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                    Text(p.title, color = t.txt, fontSize = (20 * u).sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val sub = if (p.subtitle.isNotBlank()) {
                        (if (p.season != null && p.episode != null) "S${p.season}E${p.episode} · " else "") + p.subtitle
                    } else ""
                    if (sub.isNotBlank()) Text(sub, color = t.accent, fontSize = (13 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val genres = if (!d?.genres.isNullOrEmpty()) d?.genres.orEmpty() else p.genres
                    val meta = listOfNotNull(
                        sheetTime.format(Date((p.start * 1000).toLong())) + "–" + sheetTime.format(Date((p.end * 1000).toLong())),
                        d?.year?.toString() ?: p.year?.toString(),
                        d?.mpaa ?: p.mpaa,
                        genres.take(3).joinToString(", ").ifBlank { null },
                        d?.runtime?.takeIf { it > 0 }?.let { Math.round(it / 60.0).toString() + " min" },
                    ).joinToString("  ·  ")
                    Text(meta, color = t.dim, fontSize = (12 * u).sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Spacer(Modifier.height(4.dp * u))
                    Text(d?.plot?.ifBlank { null } ?: p.plot.orEmpty(), color = t.txt, fontSize = (12.5f * u).sp, maxLines = 5, overflow = TextOverflow.Ellipsis)
                    d?.actors?.takeIf { it.isNotEmpty() }?.let {
                        Text("Starring: " + it.take(5).joinToString { a -> a.name }, color = t.dim, fontSize = (11 * u).sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    d?.studios?.takeIf { it.isNotEmpty() }?.let {
                        Text("Studio: " + it.joinToString(), color = t.dim, fontSize = (11 * u).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            Spacer(Modifier.height(8.dp * u))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp * u), verticalAlignment = Alignment.CenterVertically) {
                if (s.actions.isEmpty()) {
                    Text(s.refusal ?: "Nothing to play for this one.", color = t.dim, fontSize = (12 * u).sp)
                }
                s.actions.forEachIndexed { i, action ->
                    val on = s.sel == i
                    val label = if (action == InfoAction.RESUME) InfoActions.resumeLabel(s.place, s.verdict) else action.label
                    Box(
                        Modifier.clip(RoundedCornerShape(50)).background(if (on) t.sel else t.cell)
                            .border(if (on) 2.dp else 1.dp, if (on) t.selLine else t.dim.copy(alpha = .6f), RoundedCornerShape(50))
                            .padding(horizontal = 14.dp * u, vertical = 5.dp * u),
                    ) {
                        Text(label, color = if (on) t.selTxt else t.txt, fontSize = (12.5f * u).sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal)
                    }
                }
            }
            Text("Back  close  ·  ← →  choose  ·  OK  go", color = t.dim, fontSize = (10.5f * u).sp, modifier = Modifier.padding(top = 6.dp * u))
        }
    }
}
