package io.github.bhuyainriaoss.vespereel.ui

import android.content.Context
import android.graphics.Bitmap
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.library.History
import io.github.bhuyainriaoss.vespereel.library.Media

class LibraryActions(val play: (Media, List<Media>) -> Unit, val resume: (History.Entry) -> Unit, val openFile: () -> Unit, val openLink: () -> Unit, val settings: () -> Unit, val allow: () -> Unit)

@Composable fun LibraryScreen(allowed: Boolean, act: LibraryActions) {
    val app = LocalContext.current.app; val videos by app.library.videos.collectAsState(); val history by app.history.list.collectAsState(); val sort by app.settings.sort.flow.collectAsState()
    var search by rememberSaveable { mutableStateOf("") }; var folder by rememberSaveable { mutableStateOf<String?>(null) }
    val folders = remember(videos) { videos.orEmpty().groupingBy { it.folder }.eachCount().entries.sortedByDescending { it.value }.map { it.key }.filter { it.isNotBlank() } }
    val shown = remember(videos, search, folder, sort) {
        val l = videos.orEmpty().filter { (folder == null || it.folder == folder) && search.trim().lowercase().split(" ").all { w -> it.title.lowercase().contains(w) } }
        when (sort) { "name" -> l.sortedBy { it.title.lowercase() }; "length" -> l.sortedByDescending { it.duration }; else -> l }
    }
    val going = history.filter { !it.done && it.time > 20 }.take(12)
    Column(Modifier.fillMaxSize().background(look.shade).statusBarsPadding()) {
        Row(Modifier.padding(start = 20.dp, end = 8.dp, top = 6.dp, bottom = 10.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Field(search, "Search your videos", Modifier.weight(1f), "search") { search = it }; IconButton("gear", "Settings", onClick = act.settings) }
        LazyVerticalGrid(GridCells.Adaptive(158.dp), Modifier.weight(1f), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 24.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            if (going.isNotEmpty() && search.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                Column { Title("Continue watching"); LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp)) { items(going, { it.key }) { e -> Card(e.media, Modifier.width(230.dp), "${clock(e.duration - e.time)} left", if (e.duration > 0) (e.time / e.duration).toFloat() else 0f, { app.history.remove(e.key) }) { act.resume(e) } } } }
            }
            if (!allowed) item(span = { GridItemSpan(maxLineSpan) }) {
                Column(Modifier.padding(top = 40.dp)) {
                    Text("Your films, in one place", fontFamily = Titles, fontWeight = FontWeight(800), fontSize = 54.sp, lineHeight = 50.sp)
                    Text("Let Vespereel see the videos on this phone and they appear here. Or open a single file or a link right away.", Modifier.padding(top = 14.dp, bottom = 20.dp), color = look.soft, lineHeight = 23.sp)
                    Btn("Show my videos", icon = "film", main = true, onClick = act.allow)
                }
            } else if (videos != null) {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically) { Title(folder ?: "All videos", Modifier.weight(1f)); Box(Modifier.clip(RoundedCornerShape(6.dp)).clickable { app.settings.sort.now = when (sort) { "date" -> "name"; "name" -> "length"; else -> "date" } }.padding(10.dp)) { Text(when (sort) { "name" -> "By name"; "length" -> "Longest first"; else -> "Newest first" }, color = look.band, fontWeight = FontWeight(600), fontSize = 15.sp) } }
                        if (folders.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) { Tag("All", folder == null) { folder = null }; for (f in folders) Tag(f, folder == f) { folder = f } }
                    }
                }
                if (shown.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Hint(if (search.isNotEmpty()) "No video matches “$search”." else "There are no videos on this phone yet. Open a link, or copy some films over.", Modifier.padding(vertical = 24.dp)) }
                items(shown, { it.uri }) { m -> val past = history.find { it.key == m.key }; Card(m, Modifier, if (m.duration > 0) clock(m.duration) else m.folder, past?.let { if (it.duration > 0) (it.time / it.duration).toFloat() else 0f }) { act.play(m, shown) } }
            }
        }
        Row(Modifier.fillMaxWidth().background(look.deep).navigationBarsPadding().padding(horizontal = 20.dp, vertical = 10.dp), Arrangement.spacedBy(12.dp)) { Btn("Open file", Modifier.weight(1f), "folder", onClick = act.openFile); Btn("Open link", Modifier.weight(1f), "link", onClick = act.openLink) }
    }
}
@Composable private fun Title(text: String, modifier: Modifier = Modifier) = Text(text, modifier.padding(top = 8.dp, bottom = 10.dp), fontFamily = Titles, fontWeight = FontWeight(800), fontSize = 32.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
@Composable private fun Tag(text: String, on: Boolean, onClick: () -> Unit) = Box(Modifier.clip(RoundedCornerShape(6.dp)).background(if (on) look.band else look.lift).clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 9.dp)) { Text(text, color = if (on) look.onBand else look.text, fontSize = 14.sp, fontWeight = FontWeight(600), maxLines = 1) }

@OptIn(ExperimentalFoundationApi::class)
@Composable private fun Card(m: Media, modifier: Modifier, note: String, seen: Float?, onRemove: (() -> Unit)? = null, onClick: () -> Unit) {
    val app = LocalContext.current.app; val picture by produceState<Bitmap?>(null, m.uri) { value = app.library.picture(m) }
    Column(modifier.clip(RoundedCornerShape(6.dp)).combinedClickable(onLongClick = onRemove, onLongClickLabel = "Remove from this list", onClick = onClick)) {
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9).clip(RoundedCornerShape(6.dp)).background(look.deep), Alignment.Center) {
            picture?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) } ?: Glyph(if (m.page != null) "link" else "film", size = 30.dp, tint = look.line)
            if (seen != null && seen > 0.01f) Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color.Black.copy(alpha = .5f))) { Box(Modifier.fillMaxWidth(seen.coerceAtMost(1f)).fillMaxHeight().background(look.band)) }
        }
        Text(m.title, Modifier.padding(top = 7.dp), maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight(600), fontSize = 15.sp, lineHeight = 19.sp); Text(note, color = look.soft, fontSize = 13.sp)
    }
}
