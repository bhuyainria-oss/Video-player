package io.github.bhuyainriaoss.vespereel.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.bhuyainriaoss.vespereel.BuildConfig
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.speech.Models
import io.github.bhuyainriaoss.vespereel.text.Languages
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable fun SettingsScreen(onBack: () -> Unit) {
    val app = LocalContext.current.app; val set = app.settings; val scope = rememberCoroutineScope()
    val skip by set.skip.flow.collectAsState(); val background by set.background.flow.collectAsState(); val pip by set.pip.flow.collectAsState(); val gestures by set.gestures.flow.collectAsState(); val colours by set.colours.flow.collectAsState(); val height by set.webHeight.flow.collectAsState(); val show by set.show.flow.collectAsState()
    var round by remember { mutableIntStateOf(0) }; var busy by remember { mutableStateOf(false) }; val version by produceState<String?>(null, round) { value = withContext(Dispatchers.IO) { app.web.version } }
    Column(Modifier.fillMaxSize().background(look.shade).systemBarsPadding()) {
        Row(Modifier.padding(6.dp), verticalAlignment = Alignment.CenterVertically) { IconButton("left", "Back", onClick = onBack); Text("Settings", Modifier.padding(start = 6.dp), fontFamily = Titles, fontWeight = FontWeight(800), fontSize = 32.sp) }
        Scroller(Modifier.padding(horizontal = 22.dp)) {
            Heading("Playing"); Picker("Double tap jumps", listOf(5, 10, 15, 30).map { it to "$it seconds" }, skip) { set.skip.now = it }
            Toggle("Slide to change volume, brightness and place", gestures) { set.gestures.now = it }; Toggle("Keep playing in the background", background) { set.background.now = it }
            Toggle("Small window when you leave the app", pip) { set.pip.now = it }; Toggle("Draw the timeline in the film’s colours", colours, "For videos on this phone") { set.colours.now = it }
            Heading("Subtitles"); Picker("My subtitle language", listOf("" to "The spoken language") + app.live.languages().map { it to Languages.name(it) }, show) { set.show.now = it }
            for (m in Models.all.values) { val ready = remember(round, m.id) { app.models.ready(m.id) }; if (ready) Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text(if (m.id == Models.TRANSLATE) "Translator" else "Listening, ${m.label.lowercase()}"); Hint("${m.mb} MB downloaded") }; Btn("Remove") { if (m.id == Models.TRANSLATE) app.live.rest(); app.models.remove(m.id); round++ } } }
            Heading("Web video"); Picker("Largest picture", listOf(480, 720, 1080, 1440, 2160).map { it to "${it}p" }, height) { set.webHeight.now = it }
            Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text("yt-dlp ${version ?: ""}"); Hint("Finds the video on most sites. It updates itself; do it by hand when a site stops working.") }; Btn(if (busy) "Updating" else "Update", enabled = !busy) { busy = true; scope.launch { val before = version; runCatching { app.web.update() }.onSuccess { app.message.value = if (it == before) "yt-dlp is up to date" else "yt-dlp $it is ready" }.onFailure { app.message.value = "The update did not work. Check your connection." }; busy = false; round++ } } }
            Hint("Some sites, including YouTube, do not allow watching outside their own site or app. Check their terms.")
            Heading("Privacy"); Hint("No account, no ads, no tracking. The internet is used only for links you open, yt-dlp updates and the downloads for subtitles."); Spacer(Modifier.height(10.dp)); Btn("Clear what I watched") { app.history.clear(); app.message.value = "Cleared" }
            Heading("About"); Hint("Vespereel ${BuildConfig.VERSION_NAME} for Android. Free software under the GNU General Public License, version 3. Built with mpv, FFmpeg, yt-dlp, youtubedl-android, sherpa-onnx, Whisper and ONNX Runtime. The source code is at github.com/bhuyainria-oss/Video-player."); Spacer(Modifier.height(30.dp))
        }
    }
}
