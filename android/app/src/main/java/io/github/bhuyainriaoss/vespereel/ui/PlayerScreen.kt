package io.github.bhuyainriaoss.vespereel.ui

import android.app.Activity
import android.content.Context
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.library.Frames
import io.github.bhuyainriaoss.vespereel.speech.LiveSubtitles
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.roundToInt

private const val COLOURS = 90

@Composable fun PlayerScreen(small: Boolean, onClose: () -> Unit, onMini: () -> Unit) {
    val context = LocalContext.current; val app = context.app; val activity = context as Activity; val player = app.player; val s by player.state.collectAsState(); val live by app.live.state.collectAsState(); val skip by app.settings.skip.flow.collectAsState()
    var controls by remember { mutableStateOf(true) }; var touched by remember { mutableIntStateOf(0) }; var holding by remember { mutableStateOf(false) }; var locked by rememberSaveable { mutableStateOf(false) }; var panel by remember { mutableStateOf<String?>(null) }
    var say by remember { mutableStateOf<String?>(null) }; var said by remember { mutableIntStateOf(0) }; var shape by rememberSaveable { mutableStateOf("fit") }; var frames by remember { mutableStateOf<Frames?>(null) }; var colours by remember { mutableStateOf(IntArray(COLOURS)) }
    fun tell(t: String) { say = t; said++ }
    LaunchedEffect(said) { delay(900); say = null }
    LaunchedEffect(touched, controls, s.playing, holding, panel) { if (controls && s.playing && !holding && panel == null) { delay(3500); controls = false } }
    LaunchedEffect(s.aspect) { if (s.aspect > 0) activity.requestedOrientation = if (s.aspect >= 1) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT }
    // The film's colours are collected quietly while it plays.
    LaunchedEffect(s.media?.key, s.loaded) {
        colours = IntArray(COLOURS); val m = s.media ?: return@LaunchedEffect; if (!s.loaded) return@LaunchedEffect
        try { frames = withContext(Dispatchers.IO) { app.library.frames(m) }; if (app.settings.colours.now) withContext(Dispatchers.IO) { app.library.frames(m)?.use { f -> f.colours(COLOURS) { i, c -> val next = colours.copyOf(); next[i] = c; colours = next } } }; delay(Long.MAX_VALUE) } finally { frames?.close(); frames = null }
    }
    BackHandler { if (panel != null) panel = null else if (locked) tell("Hold the lock to unlock") else onClose() }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        val engine by player.engine.collectAsState()
        key(engine) { AndroidView({ c -> SurfaceView(c).apply { holder.addCallback(object : SurfaceHolder.Callback { override fun surfaceCreated(h: SurfaceHolder) = player.show(h.surface); override fun surfaceChanged(h: SurfaceHolder, f: Int, w: Int, height: Int) = player.size(w, height); override fun surfaceDestroyed(h: SurfaceHolder) { if (engine == player.engine.value) player.hide() } }) } }, Modifier.fillMaxSize()) }
        Written(live, s.time, controls && !small, small)
        if (small) return@Box
        Gestures(!locked, tell = ::tell, tap = { controls = !controls; touched++ }, jump = { d -> player.jump(d * skip.toDouble()); tell(if (d > 0) "$skip s forward" else "$skip s back") }, toggle = { player.toggle() }, shape = { shape = it; player.shape(it) })

        if (s.waiting && s.error == null) CircularProgressIndicator(Modifier.align(Alignment.Center).size(54.dp), color = look.band)
        if (live.offer && controls && !locked) Btn("Better ${io.github.bhuyainriaoss.vespereel.text.Languages.name(live.language).substringBefore(',')}: download 163 MB", Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 58.dp), main = true) { app.live.improve() }
        say?.let { Box(Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 58.dp).clip(RoundedCornerShape(6.dp)).background(Color.Black.copy(alpha = .72f)).padding(horizontal = 18.dp, vertical = 9.dp)) { Text(it, color = Color.White, fontWeight = FontWeight(700)) } }
        s.error?.let { e -> Column(Modifier.align(Alignment.Center).widthIn(max = 420.dp).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) { Text(e, color = Color.White, textAlign = TextAlign.Center); Spacer(Modifier.height(16.dp)); Btn("Back", onClick = onClose) } }

        CompositionLocalProvider(LocalContentColor provides Color.White) {
            if (locked) AnimatedVisibility(controls, Modifier.align(Alignment.CenterStart).safeDrawingPadding().padding(16.dp), enter = fadeIn(), exit = fadeOut()) { Btn("Unlock", icon = "lock") { locked = false } }
            else AnimatedVisibility(controls && s.error == null, Modifier.fillMaxSize(), enter = fadeIn(), exit = fadeOut()) {
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = .62f), .3f to Color.Transparent, .55f to Color.Transparent, 1f to Color.Black.copy(alpha = .8f)))) {
                    Row(Modifier.fillMaxWidth().safeDrawingPadding().padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton("left", "Back to your videos", onClick = onClose)
                        Column(Modifier.weight(1f).padding(horizontal = 6.dp)) { Text(s.media?.title ?: "", maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight(700), fontSize = 17.sp); s.media?.by?.ifBlank { null }?.let { Text(it, color = Color.White.copy(alpha = .75f), fontSize = 14.sp, maxLines = 1) } }
                        IconButton("lock", "Lock the screen") { locked = true; controls = false; tell("Screen locked") }
                        IconButton("more", "More") { panel = "more" }
                    }
                    if (!s.waiting) Row(Modifier.align(Alignment.Center), Arrangement.spacedBy(30.dp), Alignment.CenterVertically) {
                        Box(Modifier.size(56.dp), Alignment.Center) { if (player.has(-1)) IconButton("previous", "Previous", size = 30.dp) { player.previous() } }
                        Box(Modifier.size(76.dp).clip(CircleShape).background(Color.White).clickable { player.toggle(); touched++ }.semantics { contentDescription = if (s.playing) "Pause" else "Play" }, Alignment.Center) { Glyph(if (s.playing) "pause" else "play", size = 38.dp, tint = Color(0xff1b1f2a)) }
                        Box(Modifier.size(56.dp), Alignment.Center) { if (player.has(1)) IconButton("next", "Next", size = 30.dp) { player.next() } }
                    }
                    Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().safeDrawingPadding().padding(horizontal = 20.dp, vertical = 4.dp)) {
                        if (s.media?.live != true) Timeline(s, colours, frames, onHold = { holding = it }, onSeek = { player.seek(it); touched++ })
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(if (s.media?.live == true) "Live" else "${clock(s.time)} / ${clock(s.duration)}", Modifier.weight(1f), fontWeight = FontWeight(600), style = TextStyle(fontFeatureSettings = "tnum"))
                            Box(Modifier.clip(RoundedCornerShape(6.dp)).clickable { panel = "speed" }.heightIn(min = 48.dp).padding(horizontal = 12.dp), Alignment.Center) { Text("${trim(s.speed)}×", fontWeight = FontWeight(700), color = if (s.speed != 1.0) look.band else Color.White) }
                            IconButton("text", "Subtitles", on = live.on || s.selected("sub") != null) { panel = "subtitles" }
                            IconButton("volume", "Sound") { panel = "sound" }
                            IconButton("lines", "Read along", on = live.on) { panel = "lines" }
                            if (activity.packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE)) IconButton("mini", "Small window", onClick = onMini)
                            IconButton("turn", "Turn the picture") { activity.requestedOrientation = if (activity.resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE) ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE }
                        }
                    }
                }
            }
        }
        panel?.let { p -> Panel(when (p) { "subtitles" -> "Subtitles"; "make" -> "Make subtitles from sound"; "translate" -> "Translate subtitles"; "sound" -> "Sound"; "speed" -> "Speed"; "lines" -> "Read along"; "chapters" -> "Chapters"; else -> "More" }, { panel = null }) { PlayerPanel(p, s, live, shape, { shape = it; player.shape(it) }) { panel = it } } }
    }
}
fun trim(v: Double) = "%.2f".format(java.util.Locale.ROOT, v).trimEnd('0').trimEnd('.')

/** Subtitles that Vespereel made itself. The film's own ones are drawn by mpv. */
@Composable private fun Written(live: LiveSubtitles.State, time: Double, raised: Boolean, small: Boolean) {
    if (!live.on) return; val app = LocalContext.current.app; val percent by app.settings.subtitleSize.flow.collectAsState(); val wide = LocalConfiguration.current.screenWidthDp > 600
    fun line(l: List<io.github.bhuyainriaoss.vespereel.text.Cue>) = l.lastOrNull { time >= it.start && time < it.end }?.text
    val main = line(live.lines); val second = if (live.to != null && live.both) line(live.spoken) else null; val size = (if (small) 11 else if (wide) 23 else 19) * percent / 100f
    Box(Modifier.fillMaxSize().padding(horizontal = 18.dp, vertical = if (small) 4.dp else 16.dp)) {
        if (second != null) Outlined(second, size * .86f, Color(0xffffe08a), Modifier.align(Alignment.TopCenter).padding(top = if (raised) 58.dp else 0.dp))
        if (main != null) Outlined(main, size, Color.White, Modifier.align(Alignment.BottomCenter).padding(bottom = if (raised) 104.dp else 6.dp))
        else if (live.source == LiveSubtitles.Source.SOUND && live.working && live.spoken.isEmpty() && !small) Outlined("Listening", size * .8f, Color.White.copy(alpha = .8f), Modifier.align(Alignment.BottomCenter).padding(bottom = if (raised) 104.dp else 6.dp))
    }
}
@Composable private fun Outlined(text: String, size: Float, colour: Color, modifier: Modifier) = Box(modifier) {
    val style = TextStyle(fontSize = size.sp, lineHeight = (size * 1.3f).sp, fontWeight = FontWeight(600), textAlign = TextAlign.Center, fontFamily = Sans)
    Text(text, Modifier.semantics { contentDescription = "" }, color = Color.Black, style = style.copy(drawStyle = Stroke(size * .42f, join = StrokeJoin.Round))); Text(text, color = colour, style = style)
}

@Composable private fun BoxScope.Gestures(on: Boolean, tell: (String) -> Unit, tap: () -> Unit, jump: (Int) -> Unit, toggle: () -> Unit, shape: (String) -> Unit) {
    val context = LocalContext.current; val activity = context as Activity; val app = context.app; val player = app.player; val audio = remember { context.getSystemService(Context.AUDIO_SERVICE) as AudioManager }; val drags by app.settings.gestures.flow.collectAsState()
    val allowed by rememberUpdatedState(on); val sliding by rememberUpdatedState(on && drags); val onTap by rememberUpdatedState(tap); val onJump by rememberUpdatedState(jump)
    Box(Modifier.matchParentSize().semantics { contentDescription = "Film" }
        .pointerInput(Unit) {
            var before = 0.0
            detectTapGestures(onTap = { onTap() }, onDoubleTap = { if (allowed) { val third = size.width / 3; if (it.x < third) onJump(-1) else if (it.x > size.width - third) onJump(1) else toggle() } },
                onLongPress = { if (allowed && player.state.value.playing) { before = player.state.value.speed; player.speed(2.0); tell("Double speed while you hold") } }, onPress = { tryAwaitRelease(); if (before > 0) { player.speed(before); before = 0.0 } })
        }
        .pointerInput(Unit) {
            awaitEachGesture {
                val first = awaitFirstDown(requireUnconsumed = false); if (!sliding || first.position.y < size.height * .08f) return@awaitEachGesture
                var kind = ""; val from = player.state.value.time; var goal = from; val most = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC); val loud = audio.getStreamVolume(AudioManager.STREAM_MUSIC); val light = activity.window.attributes.screenBrightness.takeIf { it >= 0 } ?: .5f; var spread = 0f
                while (true) {
                    val e = awaitPointerEvent(); val down = e.changes.filter { it.pressed }; if (down.isEmpty()) break
                    if (down.size > 1) { val d = (down[0].position - down[1].position).getDistance(); if (spread == 0f) spread = d; kind = "pinch"; if (d > spread * 1.18f) { shape("fill"); tell("Fill the screen"); spread = d } else if (d < spread * .85f) { shape("fit"); tell("Show the whole picture"); spread = d }; down.forEach { it.consume() }; continue }
                    val move = down[0].position - first.position
                    if (kind == "") { if (abs(move.x) > viewConfiguration.touchSlop * 1.5f && abs(move.x) > abs(move.y) * 1.4f) kind = "seek" else if (abs(move.y) > viewConfiguration.touchSlop * 1.5f) kind = if (first.position.x < size.width / 2) "light" else "sound" }
                    if (kind == "") continue; down[0].consume(); val up = -move.y / (size.height * .75f)
                    when (kind) {
                        "seek" -> if (player.state.value.duration > 0) { goal = (from + move.x / size.width * minOf(player.state.value.duration, 180.0)).coerceIn(0.0, player.state.value.duration); tell("${clock(goal)}  (${if (goal >= from) "+" else "−"}${clock(abs(goal - from))})") }
                        "light" -> { val v = (light + up).coerceIn(.01f, 1f); activity.window.attributes = activity.window.attributes.apply { screenBrightness = v }; tell("Brightness ${(v * 100).roundToInt()}%") }
                        "sound" -> { val v = (loud + up * most).roundToInt().coerceIn(0, most); runCatching { audio.setStreamVolume(AudioManager.STREAM_MUSIC, v, 0) }; tell("Volume ${v * 100 / most}%") }
                    }
                }
                if (kind == "seek") player.seek(goal)
            }
        })
}
/** Panels sit beside the film when the phone is turned, and below it when it is upright. */
@Composable private fun BoxScope.Panel(title: String, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val side = LocalConfiguration.current.let { it.screenWidthDp > it.screenHeightDp }
    Box(Modifier.matchParentSize().clickable(indication = null, interactionSource = null, onClick = onClose).semantics { contentDescription = "Close" })
    CompositionLocalProvider(LocalLook provides Dusk, LocalContentColor provides Dusk.text) {
        Column((if (side) Modifier.align(Alignment.CenterEnd).width(390.dp).fillMaxHeight() else Modifier.align(Alignment.BottomCenter).fillMaxWidth().fillMaxHeight(.62f)).clip(if (side) RoundedCornerShape(topStart = 10.dp, bottomStart = 10.dp) else RoundedCornerShape(topStart = 10.dp, topEnd = 10.dp)).background(Dusk.shade).clickable(indication = null, interactionSource = null) {}.windowInsetsPadding(WindowInsets.safeDrawing.only(if (side) WindowInsetsSides.End + WindowInsetsSides.Vertical else WindowInsetsSides.Bottom)).padding(start = 20.dp, end = 12.dp)) {
            Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) { Text(title, Modifier.weight(1f), fontWeight = FontWeight(700), fontSize = 20.sp); IconButton("close", "Close", onClick = onClose) }
            content()
        }
    }
}
