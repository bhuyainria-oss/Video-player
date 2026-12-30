package io.github.bhuyainriaoss.vespereel.play

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.Surface
import androidx.core.content.ContextCompat
import dev.jdtech.mpv.MPVLib
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.library.Media
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONArray
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

data class Track(val id: Int, val type: String, val title: String?, val lang: String?, val codec: String?, val selected: Boolean, val external: Boolean) {
    /** Subtitles on Blu-rays and DVDs are pictures, which cannot be read or translated. */
    val picture get() = codec in setOf("hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "xsub")
}
data class Chapter(val title: String, val time: Double)
data class PlayerState(
    val media: Media? = null, val loaded: Boolean = false, val time: Double = 0.0, val duration: Double = 0.0, val cached: Double = 0.0,
    val paused: Boolean = true, val waiting: Boolean = false, val seeking: Boolean = false, val ended: Boolean = false, val speed: Double = 1.0, val aspect: Double = 0.0,
    val tracks: List<Track> = emptyList(), val chapters: List<Chapter> = emptyList(), val error: String? = null,
) {
    val playing get() = loaded && !paused && !ended
    fun selected(type: String) = tracks.find { it.type == type && it.selected }
}

/** The film engine: libmpv, which brings its own decoders and draws the picture itself. */
class Player(private val context: Context) : MPVLib.EventObserver {
    val state = MutableStateFlow(PlayerState())
    val queue = MutableStateFlow<List<Media>>(emptyList())
    var onSeek: ((Double) -> Unit)? = null

    private var mpv: MPVLib
    private var calls = queue() // in order, and never on the main thread
    private fun queue() = Executors.newSingleThreadExecutor { Thread(it, "player").apply { isDaemon = true } }
    /** Grows when a stuck engine had to be replaced, so that the screen makes a new surface for the new one. */
    val engine = MutableStateFlow(0)
    private var software = false
    private val main = Handler(Looper.getMainLooper())
    private var after: (() -> Unit)? = null

    private fun create(): MPVLib {
        val home = engineHome(context)
        val mpv = MPVLib.create(context) ?: error("The film engine could not start.")
        mpv.requestLogMessages("warn")
        for ((k, v) in mapOf(
            "config" to "yes", "config-dir" to home.path, "gpu-shader-cache-dir" to context.cacheDir.path, "icc-cache-dir" to context.cacheDir.path,
            "profile" to "fast", "vo" to "null", "force-window" to "no", "gpu-context" to "android", "opengl-es" to "yes", "ao" to "audiotrack,aaudio,opensles",
            "hwdec" to if (software) "no" else "mediacodec,mediacodec-copy", "hwdec-codecs" to "h264,hevc,mpeg4,mpeg2video,vp8,vp9,av1", "tls-verify" to "no",
            "cache" to "yes", "demuxer-max-bytes" to "96MiB", "demuxer-max-back-bytes" to "32MiB", "demuxer-readahead-secs" to "30",
            "keep-open" to "always", "idle" to "yes", "ytdl" to "no", "save-position-on-quit" to "no", "audio-set-media-role" to "yes",
            "sub-use-margins" to "yes", "sub-ass-force-margins" to "yes", "sub-scale-with-window" to "yes", "volume-max" to "200", "slang" to "", "sub-auto" to "no", "stream-lavf-o" to RECONNECT, "network-timeout" to "30",
        )) mpv.setOptionString(k, v)
        mpv.init()
        mpv.addObserver(this)
        for (n in listOf("time-pos", "duration", "demuxer-cache-time", "speed", "video-params/aspect")) mpv.observeProperty(n, MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
        for (n in listOf("pause", "paused-for-cache", "seeking", "eof-reached")) mpv.observeProperty(n, MPVLib.MpvFormat.MPV_FORMAT_FLAG)
        for (n in listOf("track-list", "chapter-list")) mpv.observeProperty(n, MPVLib.MpvFormat.MPV_FORMAT_STRING)
        return mpv
    }
    init {
        mpv = create()
        ContextCompat.registerReceiver(context, object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = pause() }, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
        context.app.scope.launch { var still = 0; var last = -1.0; while (true) { delay(1000); val s = state.value; still = if (s.playing && surface && s.error == null && s.time == last && s.cached > s.time + 1.5) still + 1 else 0; last = s.time; if (still >= 8) { still = 0; rescue() } } }
    }
    /**
     * The picture stands still although the film is there: the phone's video decoder hangs, which happens on some
     * models. Vespereel then decodes the film itself, with a new engine if the old one no longer answers.
     */
    private fun rescue() {
        val s = state.value; val m = s.media ?: return; val first = !software; software = true
        val answers = first && runCatching { calls.submit<Double?> { mpv.getPropertyDouble("speed") }.get(1, TimeUnit.SECONDS) }.getOrNull() != null
        if (answers) set("hwdec", "no") else { mpv.removeObserver(this); calls = queue(); mpv = create(); surface = false; engine.value++ }
        state.update { it.copy(waiting = true, seeking = false, loaded = false) }; load(m, s.time)
    }
    private fun run(f: MPVLib.() -> Unit) = calls.execute { runCatching { mpv.f() } }
    private fun set(name: String, value: String) = run { setPropertyString(name, value) }

    // Opening ---------------------------------------------------------------
    fun open(m: Media, startAt: Double = 0.0) {
        keepPlace(); tries = 0; broke = -100.0
        state.value = PlayerState(media = m, paused = false, waiting = true, speed = state.value.speed)
        late = 0.0; visible = true; chosen = null; load(m, startAt); focus(true)
    }
    /** mpv pauses by itself when a film ends, so whether the next one plays is decided once it has loaded. */
    private var wanted = true
    private fun load(m: Media, startAt: Double) {
        wanted = true
        val sub = if (startAt > 1) chosen else null
        after = {
            sub?.let { set("sid", it) }
            m.sound?.let { run { command(arrayOf("audio-add", it, "select")) } }
            m.subtitles.forEach { s -> run { command(arrayOf("sub-add", s.url, "auto", s.title, s.lang)) } }
        }
        val load: MPVLib.() -> Unit = {
            setPropertyString("start", if (startAt > 1) "%.2f".format(java.util.Locale.ROOT, startAt) else "none")
            setPropertyDouble("sub-delay", late); setPropertyString("audio-delay", "0"); setPropertyBoolean("sub-visibility", visible)
            setHeaders(this, m)
            setPropertyBoolean("pause", false)
            command(arrayOf("loadfile", address(context, m.uri), "replace"))
        }
        // The phone's own video decoder draws straight onto the screen, so the screen has to be there first.
        if (surface) run(load) else { waiting = load; main.postDelayed({ begin() }, 2000) }
    }
    private var tries = 0
    private var broke = -100.0
    /** A website may end the connection, or let the address expire, long before the film is over. Then the page is asked again. */
    private fun again(): Boolean {
        val s = state.value; val m = s.media ?: return false; val page = m.page ?: return false
        if (m.live || !m.uri.startsWith("http") || s.time < 1 || (s.duration > 0 && s.time > s.duration - 5)) return false
        if (s.time > broke + 20) tries = 0; broke = s.time; if (++tries > 4) return false
        state.update { it.copy(waiting = true, ended = false, error = null) }
        context.app.scope.launch { delay(700L * tries); val fresh = runCatching { context.app.web.resolve(page) }.getOrNull(); if (state.value.media?.key == m.key) load(fresh ?: m, s.time) }
        return true
    }
    private var surface = false
    private var waiting: (MPVLib.() -> Unit)? = null
    private fun begin() { waiting?.let { run(it) }; waiting = null }
    fun next(): Boolean = step(1)
    fun previous(): Boolean = step(-1)
    private fun step(d: Int): Boolean {
        val list = queue.value; val i = list.indexOfFirst { it.key == state.value.media?.key }; val m = list.getOrNull(i + d)
        if (i < 0 || m == null) return false
        open(m, context.app.history.find(m)?.takeIf { !it.done }?.time ?: 0.0); return true
    }
    fun has(d: Int): Boolean { val list = queue.value; val i = list.indexOfFirst { it.key == state.value.media?.key }; return i >= 0 && list.getOrNull(i + d) != null }
    /** The subtitle line at this moment and the exact time, whether it is shown or not. */
    fun readSubtitle(): Pair<Double, String>? = runCatching { calls.submit<Pair<Double, String>?> { runCatching { mpv.getPropertyDouble("time-pos")?.let { it to (mpv.getPropertyString("sub-text") ?: "") } }.getOrNull() }.get(1, TimeUnit.SECONDS) }.getOrNull()
    fun close() { keepPlace(); waiting = null; run { command(arrayOf("stop")) }; state.value = PlayerState(); focus(false) }
    fun keepPlace() { val s = state.value; val m = s.media ?: return; if (s.loaded && s.duration > 0) context.app.history.keep(m, s.time, s.duration) }

    // Controls --------------------------------------------------------------
    fun play() { wanted = true; if (state.value.ended) seek(0.0); focus(true); run { setPropertyBoolean("pause", false) } }
    fun pause() { wanted = false; run { setPropertyBoolean("pause", true) }; keepPlace() }
    fun toggle() = if (state.value.playing) pause() else play()
    fun seek(t: Double, exact: Boolean = true) {
        val to = t.coerceIn(0.0, state.value.duration.takeIf { it > 0 } ?: t.coerceAtLeast(0.0))
        state.update { it.copy(time = to, ended = false) }
        run { command(arrayOf("seek", "%.3f".format(java.util.Locale.ROOT, to), if (exact) "absolute+exact" else "absolute+keyframes")) }
        onSeek?.invoke(to)
    }
    fun jump(by: Double) = seek(state.value.time + by)
    fun speed(v: Double) = run { setPropertyDouble("speed", v) }
    // A reconnected film gets its subtitles back the way they were.
    private var late = 0.0
    private var visible = true
    private var chosen: String? = null
    fun select(type: String, id: Int?) { if (type == "sub") chosen = id?.toString() ?: "no"; set(if (type == "sub") "sid" else if (type == "audio") "aid" else "vid", id?.toString() ?: "no") }
    fun soundDelay(s: Double) = run { setPropertyDouble("audio-delay", s) }
    fun subtitleDelay(s: Double) { late = s; run { setPropertyDouble("sub-delay", s) } }
    fun subtitleSize(percent: Int) = run { setPropertyDouble("sub-scale", percent / 100.0) }
    fun subtitlesVisible(on: Boolean) { visible = on; run { setPropertyBoolean("sub-visibility", on) } }
    fun volume(percent: Int) = run { setPropertyInt("volume", percent) }
    fun voices(on: Boolean) = set("af", if (on) "lavfi=[dynaudnorm=f=250:g=11:p=0.9:m=12]" else "")
    /** "fit" shows everything, "fill" crops the edges, "stretch" ignores the shape. */
    fun shape(how: String) = run { setPropertyDouble("panscan", if (how == "fill") 1.0 else 0.0); setPropertyBoolean("keepaspect", how != "stretch") }
    fun repeat(on: Boolean) = set("loop-file", if (on) "inf" else "no")
    /** mpv reads the kind of subtitle from the name, so the file is copied under its own name first. */
    fun addSubtitle(uri: Uri) = calls.execute {
        runCatching {
            val name = context.app.library.let { _ -> var n = "subtitle.srt"; context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) n = it.getString(0) ?: n }; n }
            val f = File(File(context.cacheDir, "subtitles").apply { mkdirs() }, name.replace('/', '_')); context.contentResolver.openInputStream(uri)!!.use { i -> f.outputStream().use { i.copyTo(it) } }
            mpv.command(arrayOf("sub-add", f.path, "select", name))
        }.onFailure { context.app.message.value = "This subtitle file could not be opened." }
    }

    /** For the tests: behaves as if the decoder had stopped answering. */
    internal fun pretendStuck() = calls.execute { Thread.sleep(60000) }

    // Picture ---------------------------------------------------------------
    fun show(surface: Surface) = run { attachSurface(surface); setOptionString("force-window", "yes"); setPropertyString("vo", "gpu") }.also { this.surface = true; begin() }
    fun size(w: Int, h: Int) = set("android-surface-size", "${w}x$h")
    /** Has to be finished before Android takes the surface away, so this waits for it. */
    fun hide() { surface = false; val done = calls.submit { runCatching { mpv.setPropertyString("vo", "null"); mpv.setOptionString("force-window", "no"); mpv.detachSurface() } }; runCatching { done.get(2, TimeUnit.SECONDS) } }

    // What mpv says ---------------------------------------------------------
    override fun event(eventId: Int) {
        when (eventId) {
            MPVLib.MpvEvent.MPV_EVENT_FILE_LOADED -> main.post { state.update { it.copy(loaded = true, waiting = false) }; run { setPropertyBoolean("pause", !wanted) }; after?.invoke(); after = null; subtitleSize(context.app.settings.subtitleSize.now) }
        }
    }
    override fun eventEndFile(reason: Int, error: Int) {
        if (reason == MPVLib.MpvEndFileReason.MPV_END_FILE_REASON_ERROR) main.post { if (again()) return@post; state.update { it.copy(loaded = false, waiting = false, paused = true, error = if (it.media?.uri?.startsWith("http") == true) "This address could not be played. The video may have moved, or it needs you to be signed in." else "This file could not be played. It may be damaged or incomplete.") } }
    }
    override fun eventProperty(property: String, value: Double) = state.update {
        when (property) { "time-pos" -> if (it.seeking) it else it.copy(time = value); "duration" -> it.copy(duration = value); "demuxer-cache-time" -> it.copy(cached = value); "speed" -> it.copy(speed = value); "video-params/aspect" -> it.copy(aspect = value); else -> it }
    }
    override fun eventProperty(property: String, value: Boolean) {
        state.update { when (property) { "pause" -> it.copy(paused = value); "paused-for-cache" -> it.copy(waiting = value); "seeking" -> it.copy(seeking = value); "eof-reached" -> it.copy(ended = value && it.loaded); else -> it } }
        if (property == "eof-reached" && value) main.post { if (state.value.ended && !again()) { keepPlace(); next() } }
    }
    override fun eventProperty(property: String, value: String) {
        when (property) {
            "track-list" -> state.update { s -> s.copy(tracks = objects(value).map { Track(it.optInt("id"), it.optString("type"), it.optString("title").ifEmpty { null }, it.optString("lang").ifEmpty { null }, it.optString("codec").ifEmpty { null }, it.optBoolean("selected"), it.optBoolean("external")) }) }
            "chapter-list" -> state.update { s -> s.copy(chapters = objects(value).mapIndexed { i, c -> Chapter(c.optString("title").ifEmpty { "Chapter ${i + 1}" }, c.optDouble("time")) }) }
        }
    }
    private fun objects(json: String) = runCatching { val a = JSONArray(json); List(a.length()) { a.getJSONObject(it) } }.getOrDefault(emptyList())

    // Sharing the speaker with other apps -----------------------------------
    private val audio = context.getSystemService(AudioManager::class.java)
    private var resume = false
    private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
        .setOnAudioFocusChangeListener({ change ->
            when (change) {
                AudioManager.AUDIOFOCUS_LOSS -> { resume = false; pause() }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> { resume = state.value.playing; pause() }
                AudioManager.AUDIOFOCUS_GAIN -> if (resume) { resume = false; play() }
            }
        }, main).build()
    private fun focus(on: Boolean) { if (on) audio.requestAudioFocus(request) else audio.abandonAudioFocusRequest(request) }

    companion object {
        /** For FFmpeg: pick a broken connection up again. The odd prefix protects the commas inside the last value. */
        const val RECONNECT = "reconnect=1,reconnect_streamed=1,reconnect_on_network_error=1,reconnect_delay_max=5,reconnect_on_http_error=%19%429,500,502,503,504"
        /** Where mpv finds the phone's fonts. */
        fun engineHome(context: Context): File {
            val home = File(context.filesDir, "mpv").apply { mkdirs() }; val fonts = File(home, "fonts.conf")
            if (!fonts.exists()) fonts.writeText("""<?xml version="1.0"?><fontconfig><dir>/system/fonts/</dir><dir>/product/fonts/</dir><cachedir>${context.cacheDir.path}/fonts</cachedir><alias><family>sans-serif</family><prefer><family>Roboto</family><family>Noto Sans</family></prefer></alias><alias><family>serif</family><prefer><family>Noto Serif</family></prefer></alias></fontconfig>""")
            return home
        }
        /** mpv cannot open Android's own addresses, but it can read from an open file. */
        fun address(context: Context, uri: String): String {
            val u = Uri.parse(uri)
            return if (u.scheme == "content") "fdclose://" + (context.contentResolver.openFileDescriptor(u, "r") ?: error("The file is gone.")).detachFd() else if (u.scheme == "file") u.path!! else uri
        }
        fun setHeaders(mpv: MPVLib, m: Media) {
            mpv.setPropertyString("user-agent", m.headers["User-Agent"] ?: "libmpv"); mpv.setPropertyString("referrer", m.headers["Referer"] ?: "")
            mpv.command(arrayOf("change-list", "http-header-fields", "clr", ""))
            for ((k, v) in m.headers) if (k != "User-Agent" && k != "Referer" && !k.equals("Accept-Encoding", true)) mpv.command(arrayOf("change-list", "http-header-fields", "append", "$k: $v"))
        }
    }
}
