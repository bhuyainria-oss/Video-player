package io.github.bhuyainriaoss.vespereel.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.bhuyainriaoss.vespereel.library.Frames
import io.github.bhuyainriaoss.vespereel.play.PlayerState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The timeline is drawn in the film's own colours. Dragging shows the picture at that place. */
@Composable fun Timeline(s: PlayerState, colours: IntArray, frames: Frames?, modifier: Modifier = Modifier, onHold: (Boolean) -> Unit, onSeek: (Double) -> Unit) {
    var width by remember { mutableIntStateOf(1) }; var hold by remember { mutableStateOf<Float?>(null) }; val seek by rememberUpdatedState(onSeek); val held by rememberUpdatedState(onHold); val length by rememberUpdatedState(s.duration)
    val at = hold ?: if (s.duration > 0) (s.time / s.duration).toFloat().coerceIn(0f, 1f) else 0f; val band = look.band
    // Only every half percent asks for a new picture, so that dragging stays smooth.
    val step = hold?.let { (it * 200).toInt() }; val preview by produceState<Bitmap?>(null, step, frames) { value = if (step == null || frames == null) null else withContext(Dispatchers.IO) { runCatching { frames.at(step / 200.0 * length, 240, 135) }.getOrNull() } ?: value }
    Box(modifier) {
        Canvas(Modifier.fillMaxWidth().height(44.dp).onSizeChanged { width = it.width.coerceAtLeast(1) }
            .semantics { contentDescription = "Position in the film"; progressBarRangeInfo = ProgressBarRangeInfo(at, 0f..1f); setProgress { v -> seek(v * length); true } }
            .pointerInput(Unit) { awaitEachGesture { val d = awaitFirstDown(); d.consume(); held(true); hold = (d.position.x / width).coerceIn(0f, 1f)
                while (true) { val e = awaitPointerEvent(); val c = e.changes.firstOrNull { it.id == d.id } ?: break; if (!c.pressed) break; c.consume(); hold = (c.position.x / width).coerceIn(0f, 1f) }
                hold?.let { seek(it * length) }; hold = null; held(false) } }) {
            val h = (if (hold != null) 14.dp else 9.dp).toPx(); val y = (size.height - h) / 2; val x = at * size.width
            clipPath(Path().apply { addRoundRect(RoundRect(Rect(Offset(0f, y), Size(size.width, h)), CornerRadius(3.dp.toPx()))) }) {
                drawRect(Color.White.copy(alpha = .22f), Offset(0f, y), Size(size.width, h))
                if (s.duration > 0 && s.cached > s.time) drawRect(Color.White.copy(alpha = .18f), Offset(0f, y), Size((s.cached / s.duration).toFloat().coerceAtMost(1f) * size.width, h))
                if (colours.any { it != 0 }) { val w = size.width / colours.size; colours.forEachIndexed { i, c -> if (c != 0) { val from = i * w; val mid = x.coerceIn(from, from + w); if (mid > from) drawRect(Color(c), Offset(from, y), Size(mid - from + .6f, h)); if (mid < from + w) drawRect(Color(c).copy(alpha = .42f), Offset(mid, y), Size(from + w - mid + .6f, h)) } } }
                else drawRect(band, Offset(0f, y), Size(x, h))
                if (s.duration > 0) for (c in s.chapters.drop(1)) drawRect(Color.Black.copy(alpha = .75f), Offset((c.time / s.duration).toFloat() * size.width - 1.dp.toPx(), y), Size(2.dp.toPx(), h))
            }
            val tall = h + 12.dp.toPx(); drawRoundRect(Color.White, Offset((x - 2.dp.toPx()).coerceIn(0f, size.width - 4.dp.toPx()), (size.height - tall) / 2), Size(4.dp.toPx(), tall), CornerRadius(2.dp.toPx()))
        }
        hold?.let { f ->
            val box = 176.dp; val px = with(LocalDensity.current) { box.toPx() }; val left = with(LocalDensity.current) { (f * width - px / 2).coerceIn(0f, (width - px).coerceAtLeast(0f)).toDp() }
            Column(Modifier.offset(left, if (preview != null) (-128).dp else (-30).dp).width(box), horizontalAlignment = Alignment.CenterHorizontally) {
                preview?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxWidth().clip(RoundedCornerShape(5.dp)).background(Color.Black)) }
                val chapter = s.chapters.lastOrNull { it.time <= f * s.duration }?.title
                Text(listOfNotNull(clock(f * s.duration), chapter).joinToString("  "), color = Color.White, fontWeight = FontWeight(700), fontSize = 15.sp, maxLines = 1)
            }
        }
    }
}
