package io.github.bhuyainriaoss.vespereel.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.bhuyainriaoss.vespereel.R

/** Dusk takes its colours from the sky just after sunset: the blue shadow of the earth, and the rose band above it. */
data class Look(val shade: Color, val deep: Color, val lift: Color, val line: Color, val text: Color, val soft: Color, val band: Color, val onBand: Color)
val Dusk = Look(Color(0xff2a3242), Color(0xff202736), Color(0xff38435a), Color(0xff4b5871), Color(0xfff1e9e4), Color(0xffb6bfd0), Color(0xffeeb0a9), Color(0xff2a1d21))
val Dawn = Look(Color(0xffe3e9f1), Color(0xffd3dce8), Color(0xfff5f7fa), Color(0xffb3bfd0), Color(0xff222b3b), Color(0xff515d72), Color(0xffa8434a), Color.White)
val LocalLook = staticCompositionLocalOf { Dusk }
val look @Composable get() = LocalLook.current

@OptIn(ExperimentalTextApi::class)
private fun family(file: Int) = FontFamily(listOf(400, 500, 600, 700, 800).map { Font(file, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it))) })
val Sans = family(R.font.sofia_sans)
val Titles = family(R.font.sofia_titles)

@Composable fun VespereelTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val l = if (dark) Dusk else Dawn
    CompositionLocalProvider(LocalLook provides l, LocalContentColor provides l.text, LocalTextStyle provides TextStyle(fontFamily = Sans, fontSize = 16.sp, color = l.text)) {
        MaterialTheme(colorScheme = (if (dark) darkColorScheme() else lightColorScheme()).copy(primary = l.band, onPrimary = l.onBand, surface = l.shade, background = l.shade, onSurface = l.text, onBackground = l.text, surfaceVariant = l.lift, outline = l.line)) {
            CompositionLocalProvider(LocalTextStyle provides TextStyle(fontFamily = Sans, fontSize = 16.sp), content = content)
        }
    }
}

// "!" marks icons drawn with a line instead of a filled shape.
private val drawings = mapOf(
    "play" to "M7 4.5v15l12.5-7.5z", "pause" to "M7 4.5h3.6v15H7zM13.4 4.5H17v15h-3.6z", "next" to "M5 5v14l10-7zM17 5h2.4v14H17z", "previous" to "M19 5v14L9 12zM4.6 5H7v14H4.6z",
    "text" to "!M3.5 5.5h17v13h-17zM7 11.5h4M13.5 11.5H17M7 15h7", "mini" to "!M3.5 5h17v14h-17zM12 12h6v4.5h-6z", "volume" to "!M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11",
    "more" to "M6 12a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 0 1 6 12zM13.6 12a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0zM21.2 12a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0z",
    "close" to "!M6 6l12 12M18 6 6 18", "search" to "!M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20.5 20.5", "left" to "!M14.5 5.5 8 12l6.5 6.5", "check" to "!M5 12.5l4.5 4.5L19 7.5",
    "gear" to "!M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8zM12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9",
    "folder" to "!M3.5 6.5h6l2 2.5h9v10h-17z", "link" to "!M10 14l4-4M8.5 11 6 13.5a3.5 3.5 0 0 0 5 5L13.5 16M15.5 13 18 10.5a3.5 3.5 0 0 0-5-5L10.5 8", "film" to "!M4 5h16v14H4zM8 5v14M16 5v14M4 9.7h4M4 14.3h4M16 9.7h4M16 14.3h4",
    "lock" to "!M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3", "turn" to "!M4 13V6h11v3M9 11h11v8H9z", "bin" to "!M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7", "lines" to "!M4 6h16M4 11h16M4 16h10",
)
@Composable fun Glyph(name: String, modifier: Modifier = Modifier, size: Dp = 24.dp, tint: Color = LocalContentColor.current) {
    val d = drawings.getValue(name); val path = remember(name) { PathParser().parsePathString(d.removePrefix("!")).toPath() }
    Canvas(modifier.size(size)) { scale(this.size.width / 24f, pivot = androidx.compose.ui.geometry.Offset.Zero) { drawPath(path, tint, style = if (d[0] == '!') Stroke(1.8f, cap = StrokeCap.Round, join = StrokeJoin.Round) else Fill) } }
}
@Composable fun IconButton(name: String, label: String, modifier: Modifier = Modifier, size: Dp = 24.dp, on: Boolean = false, onClick: () -> Unit) =
    Box(modifier.size(48.dp).clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label }, Alignment.Center) { Glyph(name, size = size, tint = if (on) look.band else LocalContentColor.current) }

@Composable fun Btn(label: String, modifier: Modifier = Modifier, icon: String? = null, main: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    val back = if (main) look.band else look.lift; val front = if (main) look.onBand else look.text
    Row(modifier.heightIn(min = 46.dp).clip(RoundedCornerShape(6.dp)).background(back.copy(alpha = if (enabled) 1f else .45f)).clickable(enabled, role = Role.Button, onClick = onClick).padding(horizontal = 18.dp, vertical = 10.dp), Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
        if (icon != null) Glyph(icon, size = 20.dp, tint = front); Text(label, color = front, fontWeight = FontWeight(600), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
@Composable fun Hint(text: String, modifier: Modifier = Modifier) = Text(text, modifier, color = look.soft, fontSize = 14.sp, lineHeight = 20.sp)
@Composable fun Heading(text: String, modifier: Modifier = Modifier) = Text(text, modifier.padding(top = 18.dp, bottom = 6.dp), fontWeight = FontWeight(700), fontSize = 17.sp)

/** One line in a panel that can be chosen. */
@Composable fun Choice(label: String, chosen: Boolean, note: String? = null, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(6.dp)).clickable(role = Role.RadioButton, onClick = onClick).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.width(34.dp), Alignment.CenterStart) { if (chosen) Glyph("check", size = 22.dp, tint = look.band) }
    Column { Text(label, fontWeight = if (chosen) FontWeight(600) else null); if (note != null) Hint(note) }
}
@Composable fun Toggle(label: String, on: Boolean, note: String? = null, onChange: (Boolean) -> Unit) = Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(role = Role.Switch) { onChange(!on) }.padding(vertical = 6.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { Text(label); if (note != null) Hint(note) }
    Switch(on, onChange, colors = SwitchDefaults.colors(checkedThumbColor = look.onBand, checkedTrackColor = look.band, uncheckedThumbColor = look.soft, uncheckedTrackColor = look.deep, uncheckedBorderColor = look.line))
}
@Composable fun <T> Segments(items: List<Pair<T, String>>, chosen: T, onChoose: (T) -> Unit) = Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).background(look.deep).padding(3.dp)) {
    for ((id, label) in items) Box(Modifier.weight(1f).clip(RoundedCornerShape(4.dp)).background(if (id == chosen) look.lift else Color.Transparent).clickable(role = Role.RadioButton) { onChoose(id) }.heightIn(min = 40.dp).padding(horizontal = 4.dp), Alignment.Center) { Text(label, fontSize = 14.sp, color = if (id == chosen) look.text else look.soft, maxLines = 1) }
}
@Composable fun Slide(label: String, shown: String, value: Float, range: ClosedFloatingPointRange<Float>, onChange: (Float) -> Unit) = Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
    Row { Text(label, Modifier.weight(1f)); Text(shown, color = look.soft) }
    Slider(value, onChange, Modifier.semantics { contentDescription = label }, valueRange = range, colors = SliderDefaults.colors(thumbColor = look.text, activeTrackColor = look.band, inactiveTrackColor = look.line))
}
/** A field that opens a long list to choose from. */
@Composable fun <T> Picker(label: String, items: List<Pair<T, String>>, chosen: T, onChoose: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f))
        Box {
            Box(Modifier.clip(RoundedCornerShape(6.dp)).background(look.deep).clickable(role = Role.DropdownList) { open = true }.semantics { contentDescription = label }.heightIn(min = 44.dp).padding(horizontal = 14.dp), Alignment.Center) { Text(items.find { it.first == chosen }?.second ?: "Choose", fontWeight = FontWeight(600)) }
            DropdownMenu(open, { open = false }, Modifier.heightIn(max = 380.dp), containerColor = look.deep) { for ((id, name) in items) DropdownMenuItem({ Text(name, color = if (id == chosen) look.band else look.text) }, { open = false; onChoose(id) }) }
        }
    }
}
@Composable fun Field(value: String, hint: String, modifier: Modifier = Modifier, icon: String? = null, web: Boolean = false, onDone: () -> Unit = {}, onChange: (String) -> Unit) = BasicTextField(
    value, onChange, modifier.fillMaxWidth().heightIn(min = 46.dp).clip(RoundedCornerShape(6.dp)).background(look.deep).semantics { contentDescription = hint }, singleLine = true, textStyle = TextStyle(fontFamily = Sans, fontSize = 16.sp, color = look.text), cursorBrush = SolidColor(look.band),
    keyboardOptions = KeyboardOptions(keyboardType = if (web) KeyboardType.Uri else KeyboardType.Text, imeAction = if (web) ImeAction.Go else ImeAction.Search), keyboardActions = KeyboardActions(onAny = { onDone() }),
    decorationBox = { inner -> Row(Modifier.padding(horizontal = 14.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { if (icon != null) Glyph(icon, size = 20.dp, tint = look.soft); Box(Modifier.weight(1f)) { if (value.isEmpty()) Text(hint, color = look.soft, maxLines = 1); inner() }; if (value.isNotEmpty()) Box(Modifier.clickable { onChange("") }.semantics { contentDescription = "Clear" }) { Glyph("close", size = 18.dp, tint = look.soft) } } })

fun clock(t: Double): String { val s = t.coerceAtLeast(0.0).toInt(); return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60) }
@Composable fun Scroller(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) = Column(modifier.verticalScroll(rememberScrollState()), content = content)
