package io.github.bhuyainriaoss.vespereel.speech

import android.content.Context
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineSenseVoiceModelConfig
import com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import dev.jdtech.mpv.MPVLib
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.library.Media
import io.github.bhuyainriaoss.vespereel.play.Player
import io.github.bhuyainriaoss.vespereel.text.Cue
import io.github.bhuyainriaoss.vespereel.text.Heard
import io.github.bhuyainriaoss.vespereel.text.Sentences
import java.io.File
import kotlin.concurrent.thread

/**
 * Hears what is said in a film. A second, silent copy of the film engine turns the sound into plain samples,
 * so every kind of file works, and speech recognition writes down what it finds.
 */
class Listener(
    private val context: Context, private val media: Media, private val track: Int?, private val from: Double, private val model: String, private val language: String?,
    private val now: () -> Double, private val hold: () -> Boolean, private val renew: () -> Media?, private val onCue: (Cue, Boolean) -> Unit, private val onLanguage: (String) -> Unit, private val onProgress: (Double) -> Unit, private val onEnd: (Throwable?) -> Unit,
) {
    @Volatile private var alive = true
    @Volatile private var over = false
    fun start() = thread(name = "listener", priority = Thread.NORM_PRIORITY - 1) { val e = runCatching { listen() }.exceptionOrNull(); if (alive) onEnd(e) }
    fun stop() { alive = false }

    private fun listen() {
        val recogniser = OfflineRecognizer(null, config(language))
        val voice = Vad(null, VadModelConfig(sileroVadModelConfig = SileroVadModelConfig(model = context.app.models.voice.path, minSilenceDuration = 0.6f, maxSpeechDuration = 16f), sampleRate = RATE))
        var heard = 0L; val samples = FloatArray(512); var filled = 0; var tries = 0; var source = media; val web = media.uri.startsWith("http")
        try {
            while (alive) {
                val at = from + heard.toDouble() / RATE; var fresh = 0L
                hear(source, at) { bytes, n ->
                    // Samples are two bytes each, and mpv always hands over whole ones.
                    for (i in 0 until n / 2) { samples[filled++] = ((bytes[2 * i + 1].toInt() shl 8) or (bytes[2 * i].toInt() and 255)).toShort() / 32768f; if (filled == samples.size) { voice.acceptWaveform(samples.copyOf()); heard += filled; fresh += filled; filled = 0; write(voice, recogniser) } }
                    onProgress(from + heard.toDouble() / RATE)
                }
                if (!alive) break
                // Websites drop connections or let addresses expire long before a film is over, so listening goes on at the same second.
                val place = from + heard.toDouble() / RATE; val total = context.app.player.state.value.duration
                if (!web || media.live || total <= 0 || place > total - 5 || (fresh == 0L && over && !failed && tries > 0)) break
                if (fresh > RATE * 5) tries = 0
                if (++tries > 8) error("The website stopped sending the sound. Wait a moment, then start again.")
                Thread.sleep(minOf(12000L, 400L shl tries)); if (alive && tries % 3 == 2) runCatching { renew() }.getOrNull()?.let { source = it }
            }
            if (alive) { voice.flush(); write(voice, recogniser) }
        } finally { voice.release(); recogniser.release() }
    }
    private fun config(lang: String?): OfflineRecognizerConfig {
        val dir = context.app.models.folder(model); val threads = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 4)
        fun file(n: String) = File(dir, n).path
        return OfflineRecognizerConfig(modelConfig = if (model == Models.EAST) OfflineModelConfig(senseVoice = OfflineSenseVoiceModelConfig(model = file("model.int8.onnx"), language = "auto", useInverseTextNormalization = true), tokens = file("tokens.txt"), numThreads = threads)
            else OfflineModelConfig(whisper = OfflineWhisperModelConfig(encoder = file("$model-encoder.int8.onnx"), decoder = file("$model-decoder.int8.onnx"), language = lang ?: "", task = "transcribe"), tokens = file("$model-tokens.txt"), numThreads = threads))
    }
    /** Runs the silent film engine from [at] until it has nothing more to give, or until this listener is stopped. */
    private fun hear(source: Media, at: Double, take: (ByteArray, Int) -> Unit) {
        over = false; failed = false; val pipe = File(context.cacheDir, "sound-${System.nanoTime()}"); Os.mkfifo(pipe.path, OsConstants.S_IRUSR or OsConstants.S_IWUSR)
        val fd = Os.open(pipe.path, OsConstants.O_RDONLY or OsConstants.O_NONBLOCK, 0); val engine = engine(pipe, source, at)
        try {
            val bytes = ByteArray(1 shl 15); var odd = 0; var quiet = 0; var got = 0L; var silence = System.currentTimeMillis()
            while (alive) {
                if (at + got / 2.0 / RATE > now() + 120 || hold()) { Thread.sleep(150); silence = System.currentTimeMillis(); continue }
                val n = try { Os.read(fd, bytes, odd, bytes.size - odd) } catch (e: ErrnoException) { if (e.errno == OsConstants.EAGAIN) -1 else throw e }
                if (n <= 0) { if (over && ++quiet > 25) break; if (System.currentTimeMillis() - silence > 45000) { failed = true; break }; Thread.sleep(20); continue }
                quiet = 0; silence = System.currentTimeMillis(); got += n; val all = odd + n; take(bytes, all); odd = all and 1; if (odd == 1) bytes[0] = bytes[all - 1]
            }
        } finally {
            // The other engine may be waiting to hand over more sound, so keep taking it until it has gone.
            val gone = thread { runCatching { engine.command(arrayOf("stop")); engine.destroy() } }; val rest = ByteArray(1 shl 16)
            while (gone.isAlive) { runCatching { Os.read(fd, rest, 0, rest.size) }; gone.join(5) }
            Os.close(fd); pipe.delete()
        }
    }
    @Volatile private var failed = false
    private val vote = Heard.Vote()
    private fun write(voice: Vad, recogniser: OfflineRecognizer) {
        while (alive && !voice.empty()) {
            val part = voice.front(); voice.pop()
            val stream = recogniser.createStream(); if (model != Models.EAST) stream.setOption("max_tokens_per_second", "12"); stream.acceptWaveform(part.samples, RATE); recogniser.decode(stream); val r = recogniser.getResult(stream); stream.release()
            val text = Heard.clean(r.text); if (text.isEmpty()) continue
            val seconds = part.samples.size.toDouble() / RATE; val before = vote.certain
            val lang = language ?: vote.add(Heard.language(text, r.lang.filter { it in 'a'..'z' }), seconds)
            if (language == null && before == null) vote.certain?.let { if (model != Models.EAST) runCatching { recogniser.setConfig(config(it)) }; onLanguage(it) }
            val cues = Sentences.split(text, from + part.start.toDouble() / RATE, seconds, lang, clock(r.tokens, r.timestamps, seconds)); cues.forEachIndexed { i, c -> onCue(c, i < cues.size - 1) }
        }
    }
    /** Some models say when each word was spoken; otherwise time is shared out by length. */
    private fun clock(tokens: Array<String>, times: FloatArray, length: Double): (Double) -> Double {
        if (times.isEmpty() || times.size != tokens.size) return { it * length }
        val sizes = tokens.map { it.replace(Regex("<\\|[^|]*\\|>|[\\s\u2581]"), "").length }; val all = sizes.sum().coerceAtLeast(1)
        return { x -> var n = 0; var out = length; if (x < .999) for (i in tokens.indices) { if (n >= x * all - .01 && sizes[i] > 0) { out = minOf(length, times[i].toDouble()); break }; n += sizes[i] }; out }
    }
    private fun engine(pipe: File, media: Media, from: Double): MPVLib {
        val m = MPVLib.create(context) ?: error("The sound of this film could not be read."); m.requestLogMessages("no")
        for ((k, v) in mapOf("config" to "no", "vid" to "no", "sid" to "no", "ao" to "pcm", "ao-pcm-file" to pipe.path, "ao-pcm-waveheader" to "no", "audio-format" to "s16", "audio-samplerate" to "$RATE", "audio-channels" to "mono", "idle" to "yes", "ytdl" to "no", "tls-verify" to "no", "cache" to "yes", "demuxer-max-bytes" to "24MiB", "stream-lavf-o" to Player.RECONNECT, "start" to "%.2f".format(java.util.Locale.ROOT, from), "aid" to (track?.toString() ?: "auto"))) m.setOptionString(k, v)
        m.init()
        m.addObserver(object : MPVLib.EventObserver { override fun eventEndFile(reason: Int, error: Int) { if (reason == MPVLib.MpvEndFileReason.MPV_END_FILE_REASON_ERROR) failed = true; over = true } })
        Player.setHeaders(m, media); m.command(arrayOf("loadfile", Player.address(context, media.sound ?: media.uri), "replace")); return m
    }
    private companion object { const val RATE = 16000 }
}
