package io.github.bhuyainriaoss.vespereel

import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import io.github.bhuyainriaoss.vespereel.library.Library
import io.github.bhuyainriaoss.vespereel.library.Media
import io.github.bhuyainriaoss.vespereel.speech.Models
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Before
import org.junit.FixMethodOrder
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import java.io.File
import java.net.ServerSocket
import kotlin.concurrent.thread

/** Runs the real app with real files and checks what a person would see and hear. */
@RunWith(AndroidJUnit4::class) @FixMethodOrder(MethodSorters.NAME_ASCENDING)
class AppTest {
    @get:Rule val may: GrantPermissionRule = GrantPermissionRule.grant(*(if (Build.VERSION.SDK_INT >= 33) arrayOf("android.permission.READ_MEDIA_VIDEO", "android.permission.POST_NOTIFICATIONS") else arrayOf("android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE")))
    private val tools = InstrumentationRegistry.getInstrumentation(); private val context = tools.targetContext; private val app get() = context.app; private val device = UiDevice.getInstance(tools)
    private val shots = File(InstrumentationRegistry.getArguments().getString("additionalTestOutputDir") ?: context.getExternalFilesDir(null)!!.path).apply { mkdirs() }
    private fun shot(name: String) { Thread.sleep(500); device.takeScreenshot(File(shots, "$name.png")); if (name != "failed") layout(name) }
    private class Box(val name: String, val b: android.graphics.Rect)
    /** Writes down where everything is, and makes sure that no text or button lies outside the screen or on top of another. */
    private fun layout(name: String) {
        val o = java.io.ByteArrayOutputStream(); device.dumpWindowHierarchy(o); val w = device.displayWidth; val h = device.displayHeight; val all = mutableListOf<Box>()
        for (m in Regex("<node[^>]*>").findAll(o.toString())) {
            val t = m.value
            fun a(k: String) = Regex("\\b$k=\"([^\"]*)\"").find(t)?.groupValues?.get(1) ?: ""
            if (a("package") != context.packageName) continue; val label = a("text").ifEmpty { a("content-desc") }; val (x, y, r, b) = Regex("-?\\d+").findAll(a("bounds")).map { it.value.toInt() }.toList(); if (label.isNotEmpty() && label !in setOf("Film", "Close") && r > x && b > y) all += Box(label, android.graphics.Rect(x, y, r, b)) }
        note("$name, ${w}x$h: " + all.joinToString("; ") { "${it.name.replace('\n', '/').take(40)} [${it.b.left},${it.b.top} ${it.b.width()}x${it.b.height()}]" })
        for (x in all) if (x.b.left < 0 || x.b.right > w || x.b.top < 0 || x.b.bottom > h) note("  OUTSIDE $name: ${x.name.take(40)}")
        for ((i, x) in all.withIndex()) for (y in all.drop(i + 1)) { val c = android.graphics.Rect(x.b); if (x.name != y.name && c.intersect(y.b) && c.width() > 6 && c.height() > 6 && !x.b.contains(y.b) && !y.b.contains(x.b)) note("  OVERLAP $name: ${x.name.take(30)} / ${y.name.take(30)}") }
    }
    /** How many different colours the middle of the screen shows. A black picture has one. */
    private fun colours(): Int { val b = tools.uiAutomation.takeScreenshot().copy(android.graphics.Bitmap.Config.ARGB_8888, false); return buildSet { for (i in 1..30) for (j in 1..20) { val p = b.getPixel(b.width * i / 32, b.height * (j + 6) / 32); add(Triple(android.graphics.Color.red(p) / 24, android.graphics.Color.green(p) / 24, android.graphics.Color.blue(p) / 24)) } }.size }
    private fun note(s: String) { Log.i("VespereelTest", s); File(shots, "notes.txt").appendText(s + "\n") }
    private fun until(what: String, ms: Long = 20000, f: () -> Boolean) { val end = System.currentTimeMillis() + ms; while (!f()) { if (System.currentTimeMillis() > end) { shot("failed"); fail("$what. Message: ${app.message.value}. Subtitles: ${app.live.state.value}. State: ${app.player.state.value}") }; Thread.sleep(100) } }
    private val now get() = app.player.state.value
    private fun <T> ui(f: () -> T): T { var r: Result<T>? = null; tools.runOnMainSync { r = runCatching(f) }; return r!!.getOrThrow() }

    @Before fun ready() {
        device.wakeUp(); device.executeShellCommand("svc power stayon true"); device.executeShellCommand("wm dismiss-keyguard"); device.executeShellCommand("settings put secure immersive_mode_confirmations confirmed"); device.executeShellCommand("settings put global hide_error_dialogs 1")
        val r = context.contentResolver; val table = MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        val have = r.query(table, arrayOf(MediaStore.Video.Media.DISPLAY_NAME), null, null, null)!!.use { c -> buildSet { while (c.moveToNext()) add(c.getString(0)) } }
        for (n in tools.context.assets.list("")!!.filter { it.contains('.') && it !in have && Regex("(mkv|mp4|avi)$").containsMatchIn(it) }) {
            val u = r.insert(table, ContentValues().apply { put(MediaStore.Video.Media.DISPLAY_NAME, n); put(MediaStore.Video.Media.MIME_TYPE, if (n.endsWith("mkv")) "video/x-matroska" else if (n.endsWith("avi")) "video/avi" else "video/mp4"); if (Build.VERSION.SDK_INT >= 29) put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Evenings") })!!
            r.openOutputStream(u)!!.use { o -> tools.context.assets.open(n).use { it.copyTo(o) } }
        }
        ui { app.live.stop(); app.player.close() }
    }
    private fun start(i: Intent = Intent(context, MainActivity::class.java)) { context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)); device.wait(Until.hasObject(By.pkg(context.packageName).depth(0)), 15000) }
    private fun film(part: String): Media { runBlocking { app.library.refresh() }; return app.library.videos.value!!.first { it.title.contains(part) } }
    private fun open(part: String) { val m = film(part); start(Intent(Intent.ACTION_VIEW, Uri.parse(m.uri), context, MainActivity::class.java).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); until("$part should play") { now.loaded && now.time > .3 && now.duration > 1 } }
    /** The emulator's own home screen sometimes hangs and shows a message over the app. */
    private fun calm() { device.findObject(By.text("Close app"))?.click() }
    private fun tap(label: String, ms: Long = 4000) { calm(); val o = device.wait(Until.findObject(By.desc(label)), ms) ?: device.wait(Until.findObject(By.text(label)), ms); if (o == null) { shot("failed"); fail("“$label” should be on screen. There is: ${onScreen()}") }; o!!.click() }
    private fun onScreen(): String { val b = java.io.ByteArrayOutputStream(); device.dumpWindowHierarchy(b); return Regex("(?:text|content-desc|package)=\"([^\"]+)\"").findAll(b.toString()).map { it.groupValues[1] }.distinct().take(60).joinToString(" | ") }
    private fun controls() { ui { app.player.pause() }; Thread.sleep(500); repeat(5) { if (device.hasObject(By.desc("Subtitles"))) return; device.click(device.displayWidth / 2, device.displayHeight / 4); device.wait(Until.hasObject(By.desc("Subtitles")), 2500) } }

    @Test fun a_names() {
        assertEquals("Night Ferry 2021", Library.tidy("Night.Ferry.2021.1080p.WEB-DL.mkv")); assertEquals("Harbour, Season 1, episode 4, The Storm", Library.tidy("Harbour.S01E04.The.Storm.720p.HDTV.mkv")); assertEquals("VID_20240102_1200", Library.tidy("VID_20240102_1200.mp4"))
    }
    @Test fun b_library_and_player() {
        start(); Thread.sleep(3000); calm(); if (!device.wait(Until.hasObject(By.textContains("Night Ferry")), 20000)) { shot("failed"); fail("The library should show the film. It has ${app.library.videos.value?.map { it.title }}. On screen: ${device.findObjects(By.textContains("")).map { it.text }}") }; Thread.sleep(2500); shot("1-library")
        device.findObject(By.textContains("Night Ferry")).click(); until("The film should play") { now.playing && now.time > 1 }
        assertEquals(36.0, now.duration, 1.0); assertEquals(2, now.tracks.count { it.type == "audio" }); assertEquals(1, now.tracks.count { it.type == "sub" }); assertEquals(listOf("The harbour", "Open water"), now.chapters.map { it.title })
        ui { app.player.seek(20.0) }; until("Jumping should work") { !now.seeking && now.time in 19.5..25.0 }
        Thread.sleep(6000); val seen = colours(); note("Colours in the picture: $seen"); assertTrue("The picture should be visible, but it has $seen colours", seen > 4); controls(); shot("2-player"); tap("Subtitles"); device.wait(Until.hasObject(By.text("Make from sound")), 4000); shot("3-subtitles"); tap("English"); until("English subtitles should be on") { now.selected("sub") != null }; tap("Close"); ui { app.player.seek(17.0) }; Thread.sleep(1200); shot("4-film-subtitles")
        controls(); tap("More"); Thread.sleep(500); shot("5-more"); device.pressBack(); Thread.sleep(300); device.pressBack(); assertTrue(device.wait(Until.hasObject(By.text("Continue watching")), 5000) || app.history.list.value.isNotEmpty())
        Thread.sleep(800); tap("Settings"); Thread.sleep(1500); shot("6-settings")
    }
    @Test fun c_other_formats() { for (n in listOf("Old", "Ten bit", "Speech")) { open(n); note("$n: ${now.tracks.joinToString { "${it.type} ${it.codec}" }}, ${now.duration} s"); ui { app.player.seek(3.0) }; until("$n should jump") { !now.seeking && now.time >= 2.5 }; ui { app.player.close() } } }
    @Test fun d_after_one_film_comes_the_next() {
        val list = listOf(film("Speech"), film("Night Ferry")); start(); ui { app.player.queue.value = list; app.player.open(list[0]) }; until("The first film should play", 30000) { now.loaded && now.time > .3 }; ui { app.player.seek(5.5) }
        until("The next film should start by itself", 30000) { now.media!!.title.contains("Night Ferry") && now.playing && now.time > 1 }
    }
    @Test fun d_background_and_place() {
        ui { app.settings.background.now = false }; open("Night Ferry"); ui { app.player.seek(24.0) }; Thread.sleep(1500); device.pressHome(); Thread.sleep(1500)
        until("The place should be kept", 15000) { app.history.list.value.first().time > 20 }
    }
    @Test fun i_a_stuck_decoder_does_not_freeze_the_film() {
        open("Night Ferry"); until("The film should play", 30000) { now.time > 2 }; val before = app.player.engine.value; ui { app.player.pretendStuck(); app.player.state.value = now.copy(time = 3.0) }
        // The real engine is fine here, so its news is held back to look like a hang.
        val end = System.currentTimeMillis() + 30000; while (app.player.engine.value == before && System.currentTimeMillis() < end) { app.player.state.value = now.copy(time = 3.0, cached = 30.0, paused = false, loaded = true); Thread.sleep(40) }
        assertTrue("A new engine should take over", app.player.engine.value > before); until("The film should go on", 40000) { now.loaded && now.playing && now.time > 5 }; note("After the rescue: colours ${colours()}, time ${now.time}"); assertTrue(colours() > 4)
    }
    @Test fun e_web() {
        val bytes = tools.context.assets.open("Speech.mp4").readBytes(); val server = ServerSocket(0); val base = "http://127.0.0.1:${server.localPort}"
        thread(isDaemon = true) { while (true) { val c = runCatching { server.accept() }.getOrNull() ?: break; thread(isDaemon = true) { c.use { s ->
            val head = generateSequence { s.getInputStream().let { i -> val b = StringBuilder(); while (true) { val x = i.read(); if (x < 0 || x == 10) break; if (x != 13) b.append(x.toChar()) }; b.toString() } }.takeWhile { it.isNotEmpty() }.toList(); val path = head.firstOrNull()?.split(" ")?.getOrNull(1) ?: return@use; val o = s.getOutputStream()
            fun page(t: String) = o.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ${t.toByteArray().size}\r\nConnection: close\r\n\r\n$t").toByteArray())
            when { path == "/watch" -> page("<title>Harbour film</title><meta property=\"og:video\" content=\"/film.mp4\">"); path == "/hard" -> page("<html><head><title>Lighthouse</title></head><body><div id=\"p\"></div><script>jwplayer(\"p\").setup({\"file\": \"$base/film\", \"type\": \"mp4\"});</script></body></html>")
                path.startsWith("/film") -> { val m = head.firstNotNullOfOrNull { Regex("(?i)range: bytes=(\\d+)-(\\d*)").find(it) }; val a = m?.groupValues?.get(1)?.toInt() ?: 0; val z = m?.groupValues?.get(2)?.toIntOrNull() ?: (bytes.size - 1)
                    o.write(("HTTP/1.1 ${if (m != null) "206 Partial Content" else "200 OK"}\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\n${if (m != null) "Content-Range: bytes $a-$z/${bytes.size}\r\n" else ""}Content-Length: ${z - a + 1}\r\nConnection: close\r\n\r\n").toByteArray()); if (!head[0].startsWith("HEAD")) o.write(bytes, a, z - a + 1) }
                else -> o.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()) } } } } }
        start(Intent(Intent.ACTION_SEND, null, context, MainActivity::class.java).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Look at this $base/watch")); until("A page with an open video should play", 30000) { now.playing && now.time > .5 }; assertEquals("Harbour film", now.media!!.title); ui { app.player.close() }
        val t = System.currentTimeMillis(); val m = runBlocking { app.web.resolve("$base/hard") }; note("yt-dlp ${app.web.version} found “${m.title}” in ${System.currentTimeMillis() - t} ms: ${m.uri}"); assertEquals("$base/film", m.uri)
        note("yt-dlp after updating: ${runCatching { runBlocking { app.web.update() } }}")
        note("archive.org: ${runCatching { runBlocking { app.web.resolve("https://archive.org/details/BigBuckBunny_124") } }.map { it.title + " " + it.uri }}")
    }
    @Test fun f_subtitles_from_sound_in_bangla() {
        ui { app.settings.accuracy.now = "tiny"; app.settings.show.now = "bn"; app.settings.both.now = true }; open("Night Ferry")
        controls(); tap("Subtitles"); tap("Make from sound"); Thread.sleep(800); shot("7-make"); val t = System.currentTimeMillis(); runBlocking { app.models.get(listOf("tiny", Models.TRANSLATE)) }; note("Models downloaded and unpacked in ${(System.currentTimeMillis() - t) / 1000} s")
        val s = System.currentTimeMillis(); ui { app.player.seek(0.0) }; Thread.sleep(500); tap("Start", 30000); until("Bangla subtitles should appear", 150000) { app.live.state.value.shown.isNotEmpty() }; note("First Bangla line after ${(System.currentTimeMillis() - s) / 1000.0} s")
        until("The whole film should be heard and translated", 300000) { app.live.state.value.done }; val st = app.live.state.value; note("Heard in ${(System.currentTimeMillis() - s) / 1000.0} s\n${st.spoken.joinToString("\n") { "%.1f %s".format(it.start, it.text.replace('\n', ' ')) }}\n${st.shown.joinToString("\n") { "%.1f %s".format(it.start, it.text.replace('\n', ' ')) }}")
        assertTrue(st.shown.all { c -> c.text.any { it in '\u0980'..'\u09ff' } }); assertEquals("en", st.spoken.first().lang); val c = st.shown[1]; ui { app.player.pause(); app.player.seek(c.start + .6) }; Thread.sleep(4500); shot("8-bangla"); controls(); tap("Read along"); Thread.sleep(700); shot("9-lines")
    }
    @Test fun h_japanese_from_an_unreliable_website() {
        val bytes = tools.context.assets.open("Japanese.mp4").readBytes(); val server = ServerSocket(0); val base = "http://127.0.0.1:${server.localPort}"; var cuts = 0; val piece = bytes.size / 5
        thread(isDaemon = true) { while (true) { val c = runCatching { server.accept() }.getOrNull() ?: break; thread(isDaemon = true) { runCatching { c.use { s ->
            val i = s.getInputStream().bufferedReader(); val head = generateSequence { i.readLine() }.takeWhile { it.isNotEmpty() }.toList(); val o = s.getOutputStream()
            val a = head.firstNotNullOfOrNull { Regex("(?i)range: bytes=(\\d+)-").find(it) }?.groupValues?.get(1)?.toInt() ?: 0
            if (++cuts % 5 == 4) o.write("HTTP/1.1 503 Busy\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
            else { o.write(("HTTP/1.1 206 Partial Content\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\nContent-Range: bytes $a-${bytes.size - 1}/${bytes.size}\r\nContent-Length: ${bytes.size - a}\r\nConnection: close\r\n\r\n").toByteArray()); if (!head[0].startsWith("HEAD")) { o.write(bytes, a, minOf(piece, bytes.size - a)); o.flush() } }
        } } } } }
        runBlocking { app.models.get(listOf("tiny", Models.EAST, Models.TRANSLATE)) }; ui { app.settings.accuracy.now = "tiny"; app.settings.both.now = true }
        start(Intent(Intent.ACTION_SEND, null, context, MainActivity::class.java).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "$base/film.mp4")); until("The Japanese video should play", 40000) { now.loaded && now.time > .3 && now.media!!.uri.startsWith(base) }
        ui { app.live.fromSound(null, "en", true) }; until("Everything should be heard and translated", 300000) { app.live.state.value.done && app.live.state.value.shown.isNotEmpty() }; val st = app.live.state.value
        note("Japanese, language ${st.language}, ${cuts} connections, played to ${now.time} of ${now.duration}\n${(st.spoken + st.shown).joinToString("\n") { "%.1f %s".format(it.start, it.text.replace('\n', ' ')) }}")
        assertEquals("ja", st.language); assertTrue(st.shown.last().end > now.duration - 14); until("The film should play to its end", 90000) { now.time > now.duration - 6 }; ui { app.player.pause(); app.player.seek(24.0) }; Thread.sleep(3000); shot("11-japanese")
    }
    @Test fun g_translating_the_films_own_subtitles() {
        ui { app.settings.both.now = true }; runBlocking { app.models.get(listOf(Models.TRANSLATE)) }; open("Night Ferry"); ui { app.player.seek(0.0); app.live.fromTrack(now.tracks.first { it.type == "sub" }.id, "en", "de", true) }; val began = System.currentTimeMillis()
        until("The first German line should appear", 90000) { app.live.state.value.shown.isNotEmpty() }; note("First German line ${System.currentTimeMillis() - began} ms after starting"); ui { app.player.seek(0.0); app.player.play() }; until("The film should go on", 60000) { now.time > 27 }; until("All German lines should appear", 150000) { app.live.state.value.shown.any { it.text.contains("Hafen") } }; val st = app.live.state.value; note(st.shown.joinToString("\n") { "%.1f–%.1f %s".format(it.start, it.end, it.text.replace('\n', '/')) }); assertTrue(st.shown.any { it.text.contains("Hafen") }); ui { app.player.pause(); app.player.seek(25.5) }; Thread.sleep(4500); shot("10-german")
    }
}
