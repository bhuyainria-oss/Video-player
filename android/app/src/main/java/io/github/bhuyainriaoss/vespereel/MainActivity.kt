package io.github.bhuyainriaoss.vespereel

import android.Manifest
import android.app.PictureInPictureParams
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import io.github.bhuyainriaoss.vespereel.library.History
import io.github.bhuyainriaoss.vespereel.library.Media
import io.github.bhuyainriaoss.vespereel.play.PlaybackService
import io.github.bhuyainriaoss.vespereel.ui.*
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private companion object { var open = 0 }
    private val screen = MutableStateFlow("library")
    private val allowed = MutableStateFlow(false)
    private val small = MutableStateFlow(false)
    private val asking = MutableStateFlow(false)
    private val finding = MutableStateFlow<Job?>(null)

    private val pick = registerForActivityResult(ActivityResultContracts.OpenDocument()) { u -> u?.let { runCatching { contentResolver.takePersistableUriPermission(it, Intent.FLAG_GRANT_READ_URI_PERMISSION) }; play(app.library.describe(it), emptyList()) } }
    private val permission = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { look() }
    private val needed get() = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_VIDEO else Manifest.permission.READ_EXTERNAL_STORAGE
    /** On Android 14 the person may allow just a few videos. */
    private fun mayRead() = listOfNotNull(needed, if (Build.VERSION.SDK_INT >= 34) Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED else null).any { ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED }
    private fun look() { allowed.value = mayRead(); if (allowed.value) lifecycleScope.launch { app.library.refresh() } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState); enableEdgeToEdge(); look()
        if (app.player.state.value.media != null) show("player")
        lifecycleScope.launch { app.player.state.map { it.playing }.distinctUntilChanged().collect { on -> if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); setMini() } }
        lifecycleScope.launch { app.player.state.map { it.media?.key }.distinctUntilChanged().collect { key -> app.live.stop(); if (key != null) runCatching { ContextCompat.startForegroundService(this@MainActivity, Intent(this@MainActivity, PlaybackService::class.java)) } } }
        lifecycleScope.launch { while (true) { delay(10000); if (app.player.state.value.playing) app.player.keepPlace() } }
        setContent { VespereelTheme { Everything() } }
        if (savedInstanceState == null) handle(intent)
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); handle(intent) }
    /** A film from a file manager, or a link shared from a browser or another app. */
    private fun handle(i: Intent) {
        val uri = i.data
        when (i.action) {
            Intent.ACTION_VIEW -> if (uri?.scheme in setOf("content", "file")) play(app.library.describe(uri!!), emptyList()) else if (uri != null) openAddress(uri.toString())
            Intent.ACTION_SEND -> i.getStringExtra(Intent.EXTRA_TEXT)?.let { openAddress(it) }
        }
    }

    private fun show(s: String) {
        screen.value = s; val bars = WindowCompat.getInsetsController(window, window.decorView)
        if (s == "player") { bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; bars.hide(WindowInsetsCompat.Type.systemBars()) }
        else { bars.show(WindowInsetsCompat.Type.systemBars()); requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED; window.attributes = window.attributes.apply { screenBrightness = -1f } }
    }
    private fun play(m: Media, list: List<Media>) {
        val past = app.history.find(m)?.takeIf { !it.done }; app.player.queue.value = list
        runCatching { app.player.open(m, past?.time ?: 0.0) }; show("player")
        if (past != null && past.time > 20) app.message.value = "Continuing at ${clock(past.time)}"
    }
    private fun resume(e: History.Entry) { val page = e.media.page; if (page != null) openAddress(page) else play(e.media, emptyList()) }
    fun openAddress(text: String) {
        finding.value?.cancel()
        finding.value = lifecycleScope.launch { try { play(app.web.resolve(text), emptyList()) } catch (e: Exception) { if (e is kotlinx.coroutines.CancellationException) throw e; app.message.value = e.message ?: "This page could not be played." } finally { finding.value = null } }
    }
    private fun leave() { app.live.rest(); app.player.close(); show("library"); if (allowed.value) lifecycleScope.launch { app.library.refresh() } }

    // The small window ------------------------------------------------------
    private fun shape(): PictureInPictureParams { val a = app.player.state.value.aspect.takeIf { it > 0 } ?: (16 / 9.0); val b = PictureInPictureParams.Builder().setAspectRatio(Rational((a.coerceIn(.42, 2.39) * 1000).toInt(), 1000)); if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(app.settings.pip.now && screen.value == "player" && app.player.state.value.playing); return b.build() }
    private fun canMini() = packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    private fun setMini() { if (canMini()) runCatching { setPictureInPictureParams(shape()) } }
    private fun mini() { if (canMini()) runCatching { enterPictureInPictureMode(shape()) } }
    override fun onUserLeaveHint() { super.onUserLeaveHint(); if (Build.VERSION.SDK_INT < 31 && app.settings.pip.now && screen.value == "player" && app.player.state.value.playing) mini() }
    override fun onPictureInPictureModeChanged(on: Boolean, newConfig: Configuration) { super.onPictureInPictureModeChanged(on, newConfig); small.value = on }
    override fun onStart() { super.onStart(); open++; look() }
    override fun onStop() { super.onStop(); open--; if (!isChangingConfigurations && open == 0) { if (!app.settings.background.now) app.player.pause() else app.player.keepPlace() } }

    @Composable private fun Everything() {
        val where by screen.collectAsState(); val may by allowed.collectAsState(); val mini by small.collectAsState(); val ask by asking.collectAsState(); val job by finding.collectAsState(); val message by app.message.collectAsState()
        LaunchedEffect(message) { if (message != null) { delay(4500); app.message.value = null } }
        Box(Modifier.fillMaxSize().semantics { testTagsAsResourceId = true }) {
            when (where) {
                "player" -> PlayerScreen(mini, ::leave, ::mini)
                "settings" -> { BackHandler { show("library") }; SettingsScreen { show("library") } }
                else -> LibraryScreen(may, LibraryActions(::play, ::resume, { pick.launch(arrayOf("video/*", "audio/*", "application/x-matroska", "application/octet-stream")) }, { asking.value = true }, { show("settings") }) {
                    permission.launch(listOfNotNull(needed, if (Build.VERSION.SDK_INT >= 34) Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED else null, if (Build.VERSION.SDK_INT >= 33) Manifest.permission.POST_NOTIFICATIONS else null).toTypedArray()) })
            }
            if (ask) LinkDialog({ asking.value = false }) { asking.value = false; openAddress(it) }
            job?.let { j -> Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .55f)).clickable(enabled = false) {}, Alignment.Center) { Column(Modifier.clip(RoundedCornerShape(10.dp)).background(look.shade).padding(26.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) { CircularProgressIndicator(color = look.band); Text("Finding the video"); Btn("Cancel") { j.cancel() } } } }
            if (!mini) message?.let { Box(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(start = 20.dp, end = 20.dp, bottom = 84.dp).widthIn(max = 480.dp).clip(RoundedCornerShape(8.dp)).background(look.text).clickable { app.message.value = null }.padding(horizontal = 18.dp, vertical = 13.dp)) { Text(it, color = look.shade, fontWeight = FontWeight(600)) } }
        }
    }
    @Composable private fun LinkDialog(close: () -> Unit, open: (String) -> Unit) {
        var text by remember { mutableStateOf("") }; BackHandler(onBack = close)
        LaunchedEffect(Unit) { val c = getSystemService(android.content.ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()?.trim(); if (c != null && Regex("^https?://\\S+$").matches(c)) text = c }
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .55f)).clickable(indication = null, interactionSource = null, onClick = close).imePadding(), Alignment.Center) {
            Column(Modifier.padding(20.dp).widthIn(max = 480.dp).clip(RoundedCornerShape(10.dp)).background(look.shade).clickable(indication = null, interactionSource = null) {}.padding(22.dp), Arrangement.spacedBy(14.dp)) {
                Text("Open link", fontWeight = FontWeight(700), fontSize = 20.sp); Field(text, "https://", web = true, onDone = { if (text.isNotBlank()) open(text) }) { text = it }
                Hint("The address of a web page, a video file or a live stream. In a browser or another app you can also share a link to Vespereel.")
                Row(Modifier.align(Alignment.End), Arrangement.spacedBy(10.dp)) { Btn("Cancel", onClick = close); Btn("Play", main = true, enabled = text.isNotBlank()) { open(text) } }
            }
        }
    }
}
