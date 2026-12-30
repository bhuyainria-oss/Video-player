package io.github.bhuyainriaoss.vespereel.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.bhuyainriaoss.vespereel.App
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.play.PlayerState
import io.github.bhuyainriaoss.vespereel.play.Track
import io.github.bhuyainriaoss.vespereel.speech.LiveSubtitles
import io.github.bhuyainriaoss.vespereel.speech.Models
import io.github.bhuyainriaoss.vespereel.text.Languages
import io.github.bhuyainriaoss.vespereel.text.SubtitleFile
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private fun Track.name() = listOfNotNull(Languages.short(lang)?.let { Languages.name(it) }, title).ifEmpty { listOf("Track $id") }.joinToString(", ")

@Composable fun ColumnScope.PlayerPanel(which: String, s: PlayerState, live: LiveSubtitles.State, shape: String, onShape: (String) -> Unit, go: (String?) -> Unit) {
    val app = LocalContext.current.app; val player = app.player
    when (which) {
        "subtitles" -> {
            val add = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let { u -> app.live.stop(); player.addSubtitle(u) } }; var late by remember { mutableFloatStateOf(0f) }; val size by app.settings.subtitleSize.flow.collectAsState()
            Scroller(Modifier.weight(1f)) {
                Choice("Off", !live.on && s.selected("sub") == null) { app.live.stop(); player.select("sub", null) }
                for (t in s.tracks.filter { it.type == "sub" }) Choice(t.name(), !live.on && t.selected, if (t.picture) "Picture subtitles, which cannot be translated" else null) { app.live.stop(); player.select("sub", t.id) }
                if (live.on) Choice(if (live.source == LiveSubtitles.Source.SOUND) "Made from sound" + (live.to?.let { ", ${Languages.name(it)}" } ?: "") else "Translated into ${Languages.name(live.to)}", true) {}
                Spacer(Modifier.height(12.dp)); Btn("Make from sound", Modifier.fillMaxWidth(), main = true) { go("make") }
                Spacer(Modifier.height(8.dp)); Btn("Translate subtitles", Modifier.fillMaxWidth(), enabled = s.tracks.any { it.type == "sub" && !it.picture }) { go("translate") }
                Spacer(Modifier.height(8.dp)); Btn("Add a subtitle file", Modifier.fillMaxWidth(), "folder") { add.launch(arrayOf("*/*")) }
                Heading("Look and timing")
                Slide("Size", "$size%", size.toFloat(), 50f..200f) { app.settings.subtitleSize.now = it.toInt(); player.subtitleSize(it.toInt()) }
                if (!live.on) Slide("Show later or earlier", "${if (late > 0) "+" else ""}${trim(late.toDouble())} s", late, -10f..10f) { late = Math.round(it * 10) / 10f; player.subtitleDelay(late.toDouble()) }
                Spacer(Modifier.height(16.dp))
            }
        }
        "make" -> Make(s, live, go)
        "translate" -> Translate(s, go)
        "sound" -> {
            var late by remember { mutableFloatStateOf(0f) }; var loud by remember { mutableFloatStateOf(100f) }; var clear by remember { mutableStateOf(false) }
            Scroller(Modifier.weight(1f)) {
                for (t in s.tracks.filter { it.type == "audio" }) Choice(t.name(), t.selected, t.codec?.uppercase()) { player.select("audio", t.id) }
                if (s.tracks.none { it.type == "audio" }) Hint("This video has no sound.")
                Heading("Adjust"); Toggle("Clearer voices", clear, "Raises quiet speech and holds back loud effects") { clear = it; player.voices(it) }
                Slide("Louder than normal", "${loud.toInt()}%", loud, 100f..200f) { loud = it; player.volume(it.toInt()) }
                Slide("Sound later or earlier", "${if (late > 0) "+" else ""}${trim(late.toDouble())} s", late, -3f..3f) { late = Math.round(it * 20) / 20f; player.soundDelay(late.toDouble()) }
            }
        }
        "speed" -> Scroller(Modifier.weight(1f)) { Slide("Speed", "${trim(s.speed)}×", s.speed.toFloat(), .25f..3f) { player.speed(Math.round(it * 20) / 20.0) }; for (v in listOf(.5, .75, 1.0, 1.25, 1.5, 2.0)) Choice("${trim(v)}×" + if (v == 1.0) ", normal" else "", s.speed == v) { player.speed(v) }; Hint("The pitch of voices stays the same. Hold a finger on the film for double speed.", Modifier.padding(vertical = 12.dp)) }
        "chapters" -> LazyColumn(Modifier.weight(1f)) { itemsIndexed(s.chapters) { i, c -> val on = s.time >= c.time && (s.chapters.getOrNull(i + 1)?.time ?: Double.MAX_VALUE) > s.time; Choice(c.title, on, clock(c.time)) { player.seek(c.time) } } }
        "lines" -> Lines(s, live, go)
        else -> {
            var repeat by remember { mutableStateOf(false) }; val sleep by sleepAt.collectAsState(); val background by app.settings.background.flow.collectAsState()
            Scroller(Modifier.weight(1f)) {
                if (s.chapters.isNotEmpty()) { Btn("Chapters", Modifier.fillMaxWidth(), "lines") { go("chapters") } }
                Heading("Picture"); Segments(listOf("fit" to "Whole", "fill" to "Fill", "stretch" to "Stretch"), shape, onShape)
                Heading("Sleep timer"); Segments(listOf(0 to "Off", 15 to "15 min", 30 to "30 min", 60 to "1 hour"), sleep) { sleep(app, it) }
                Heading("Playing"); Toggle("Repeat this video", repeat) { repeat = it; player.repeat(it) }; Toggle("Keep playing in the background", background, "The sound goes on when you leave the app or lock the phone") { app.settings.background.now = it }
                Heading("About this video"); s.media?.let { m -> Hint(listOfNotNull(m.title, m.folder.ifBlank { null }, m.page, s.tracks.find { it.type == "video" && it.selected }?.codec?.let { "Picture: ${it.uppercase()}" }, s.selected("audio")?.codec?.let { "Sound: ${it.uppercase()}" }).joinToString("\n")) }
                Spacer(Modifier.height(16.dp))
            }
        }
    }
}

private val sleepAt = kotlinx.coroutines.flow.MutableStateFlow(0)
private var sleeper: Job? = null
private fun sleep(app: App, minutes: Int) { sleepAt.value = minutes; sleeper?.cancel(); if (minutes > 0) sleeper = app.scope.launch { delay(minutes * 60000L); app.player.pause(); sleepAt.value = 0 } }

/** The button that first downloads what is missing, with its progress. */
@Composable private fun GetAndGo(ids: List<String>, label: String, stop: (() -> Unit)? = null, go: () -> Unit) {
    val app = LocalContext.current.app; val p by app.models.progress.collectAsState(); val missing = remember(ids, p == null) { app.models.missing(ids) }
    if (missing.any { it.id == Models.TRANSLATE }) Hint("The translator is VoxNexus-MT. It is free for personal use; its terms are saved with it.", Modifier.padding(top = 8.dp))
    val text = p?.let { (if (it.unpacking) "Unpacking" else "Downloading") + (if (it.of > 1) " ${it.step} of ${it.of}" else "") + ", ${(it.part * 100).toInt()}%" } ?: if (missing.isEmpty()) label else "Download ${missing.sumOf { it.mb }} MB and ${label.lowercase()}"
    Row(Modifier.padding(top = 10.dp, bottom = 12.dp), Arrangement.spacedBy(10.dp)) {
        if (stop != null) Btn("Stop", onClick = stop)
        Btn(text, Modifier.weight(1f), main = true, enabled = p == null) { if (missing.isEmpty()) go() else app.scope.launch { runCatching { app.models.get(ids) }.onSuccess { go() }.onFailure { app.message.value = it.message ?: "The download did not finish." } } }
    }
}
@Composable private fun ColumnScope.Make(s: PlayerState, live: LiveSubtitles.State, go: (String?) -> Unit) {
    val app = LocalContext.current.app; val set = app.settings; val accuracy by set.accuracy.flow.collectAsState(); val both by set.both.flow.collectAsState(); val show by set.show.flow.collectAsState()
    var spoken by remember { mutableStateOf(Languages.short(s.selected("audio")?.lang)?.takeIf { it in Languages.spoken } ?: set.spoken.now) }
    val to = show.ifEmpty { null }; val from = spoken.takeIf { it != "auto" }; val unknown = to != null && from != null && from !in Languages.translator
    Scroller(Modifier.weight(1f)) {
        Hint("Vespereel listens to the film and writes what is said. This happens on your phone, and the sound is never sent anywhere.", Modifier.padding(bottom = 8.dp))
        Picker("Spoken in the film", listOf("auto" to "Find out by itself") + Languages.spoken.map { it to Languages.name(it) }.sortedBy { it.second }, spoken) { spoken = it; set.spoken.now = it }
        Picker("Show subtitles in", listOf("" to "The spoken language") + app.live.languages().map { it to Languages.name(it) }, show) { set.show.now = it }
        if (to != null && to != from) Toggle("Show the spoken language too", both, "Both at once, helpful for learning") { set.both.now = it }
        Heading("Accuracy"); val sizes = listOf("tiny", "base", "turbo").map { Models.all.getValue(it) }; Segments(sizes.map { it.id to it.label }, accuracy) { set.accuracy.now = it }; Hint(if (from in Languages.east && accuracy != "turbo") "A model made for this language is used, unless you choose Most accurate." else sizes.first { it.id == accuracy }.detail, Modifier.padding(top = 8.dp))
        Hint("It starts from where you are in the film. Names, songs and fast speech often come out wrong. This uses a lot of battery.", Modifier.padding(vertical = 14.dp))
    }
    if (unknown) Hint("The translator does not know ${Languages.name(from)}. Show the subtitles in the spoken language instead.", Modifier.padding(vertical = 14.dp))
    else GetAndGo(app.live.needs(true, from, to), "Start", if (live.on) ({ app.live.stop(); go(null) }) else null) { if (app.player.state.value.media != null) { app.live.fromSound(from, to, both); go(null) } }
}
@Composable private fun ColumnScope.Translate(s: PlayerState, go: (String?) -> Unit) {
    val app = LocalContext.current.app; val set = app.settings; val both by set.both.flow.collectAsState(); val show by set.show.flow.collectAsState(); val tracks = s.tracks.filter { it.type == "sub" && !it.picture }
    var track by remember { mutableStateOf(tracks.find { it.selected } ?: tracks.firstOrNull()) }; var from by remember(track) { mutableStateOf(Languages.short(track?.lang)?.takeIf { it in Languages.translator } ?: "en") }; val all = app.live.languages().map { it to Languages.name(it) }
    Scroller(Modifier.weight(1f)) {
        Picker("Subtitles", tracks.map { it.id to it.name() }, track?.id) { id -> track = tracks.find { it.id == id } }
        Picker("Written in", all, from) { from = it }; Picker("Translate into", all, show.ifEmpty { null }) { set.show.now = it ?: "" }
        Toggle("Show the original too", both, "Both at once, helpful for learning") { set.both.now = it }
        Hint("This happens on your phone. Lines are translated shortly before they appear, so the first ones after a jump may be missing.", Modifier.padding(vertical = 14.dp))
    }
    val t = track
    if (t == null) Hint("This film has no subtitles that can be read. Make them from the sound instead.", Modifier.padding(vertical = 12.dp)) else if (show.isEmpty() || show == from) Hint("Choose the language you want to read.", Modifier.padding(vertical = 12.dp))
    else GetAndGo(listOf(Models.TRANSLATE), "Translate") { if (app.player.state.value.media != null) { app.live.fromTrack(t.id, from, show, both); go(null) } }
}
@Composable private fun ColumnScope.Lines(s: PlayerState, live: LiveSubtitles.State, go: (String?) -> Unit) {
    val context = LocalContext.current; val app = context.app; var search by remember { mutableStateOf("") }
    if (!live.on || live.lines.isEmpty()) { Column(Modifier.weight(1f)) { Hint(if (live.on) "The first lines appear here in a moment." else "Make or translate subtitles, and the lines appear here. You can read along, search what was said and jump to any line.", Modifier.padding(vertical = 10.dp)); if (!live.on) Btn("Make from sound", main = true) { go("make") } }; return }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/x-subrip")) { u -> u?.let { runCatching { context.contentResolver.openOutputStream(it)!!.use { o -> o.write(SubtitleFile.srt(live.lines).toByteArray()) } }.onSuccess { app.message.value = "Subtitles saved" }.onFailure { app.message.value = "The file could not be saved." } } }
    val lines = live.lines.filter { it.text.contains(search, true) }; val now = lines.indexOfLast { it.start <= s.time }; val list = rememberLazyListState(); LaunchedEffect(now) { if (now >= 0 && search.isEmpty() && !list.isScrollInProgress) list.animateScrollToItem(now, -160) }
    Field(search, "Search what was said", icon = "search") { search = it }
    LazyColumn(Modifier.weight(1f).padding(vertical = 8.dp), list) { itemsIndexed(lines, { _, c -> c.start }) { i, c -> Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(if (i == now) look.lift else Color.Transparent).clickable { app.player.seek(c.start) }.padding(10.dp)) { Text(clock(c.start), Modifier.width(58.dp), color = look.soft, fontSize = 14.sp); Text(c.text.replace('\n', ' '), Modifier.weight(1f), fontWeight = if (i == now) FontWeight(600) else null, lineHeight = 21.sp) } } }
    Btn("Save as subtitle file", Modifier.fillMaxWidth().padding(bottom = 10.dp)) { save.launch("${s.media?.title?.replace(Regex("[\\\\/:*?\"<>|]"), " ") ?: "Subtitles"}${(live.to ?: live.from)?.let { ".$it" } ?: ""}.srt") }
}
