package io.github.bhuyainriaoss.vespereel.speech

import android.content.Context
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import dev.jdtech.mpv.MPVLib
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.library.Media
import io.github.bhuyainriaoss.vespereel.play.Player
import io.github.bhuyainriaoss.vespereel.text.Cue
import io.github.bhuyainriaoss.vespereel.text.Sentences
import java.io.File
import kotlin.concurrent.thread

/**
 * Hears what is said in a film. A second, silent copy of the film engine turns the sound into plain samples,
 * so every kind of file works, and speech recognition writes down what it finds.
 */
class Listener(
    private val context: Context, private val media: Media, private val track: Int?, private val from: Double, private val model: String, private val language: String?,
    private val now: () -> Double, private val onCue: (Cue) -> Unit, private val onProgress: (Double) -> Unit, private val onEnd: (Throwable?) -> Unit,
) {
    @Volatile private var alive = true
    @Volatile private var over = false
    fun start() = thread(name = "listener", priority = Thread.NORM_PRIORITY - 1) { val e = runCatching { listen() }.exceptionOrNull(); if (alive) onEnd(e) }
    fun stop() { alive = false }

    private fun listen() {
        val dir = context.app.models.folder(model); fun file(n: String) = File(dir, "$model-$n").path
        val cores = Runtime.getRuntime().availableProcessors()
        val recogniser = OfflineRecognizer(null, OfflineRecognizerConfig(modelConfig = OfflineModelConfig(whisper = OfflineWhisperModelConfig(encoder = file("encoder.int8.onnx"), decoder = file("decoder.int8.onnx"), language = language ?: "", task = "transcribe"), tokens = file("tokens.txt"), numThreads = (cores / 2).coerceIn(1, 4))))
        val voice = Vad(null, VadModelConfig(sileroVadModelConfig = SileroVadModelConfig(model = context.app.models.voice.path, minSilenceDuration = 0.35f, maxSpeechDuration = 7f), sampleRate = RATE))
        val pipe = File(context.cacheDir, "sound-${System.nanoTime()}"); Os.mkfifo(pipe.path, OsConstants.S_IRUSR or OsConstants.S_IWUSR)
        val fd = Os.open(pipe.path, OsConstants.O_RDONLY or OsConstants.O_NONBLOCK, 0); val engine = engine(pipe)
        try {
            val bytes = ByteArray(1 shl 15); val samples = FloatArray(512); var filled = 0; var half = -1; var heard = 0L; var quiet = 0
            while (alive) {
                if (from + heard.toDouble() / RATE > now() + 120) { Thread.sleep(200); continue } // two minutes ahead is plenty
                val n = try { Os.read(fd, bytes, 0, bytes.size) } catch (e: ErrnoException) { if (e.errno == OsConstants.EAGAIN) -1 else throw e }
                if (n <= 0) { if (over && ++quiet > 25) break; Thread.sleep(20); continue }
                quiet = 0
                for (i in 0 until n) {
                    if (half < 0) { half = bytes[i].toInt() and 255; continue }
                    samples[filled++] = ((bytes[i].toInt() shl 8) or half).toShort() / 32768f; half = -1
                    if (filled == samples.size) { voice.acceptWaveform(samples.copyOf()); heard += filled; filled = 0; write(voice, recogniser) }
                }
                onProgress(from + heard.toDouble() / RATE)
            }
            if (alive) { voice.flush(); write(voice, recogniser) }
        } finally {
            // The other engine may be waiting to hand over more sound, so keep taking it until it has gone.
            val gone = thread { runCatching { engine.command(arrayOf("stop")); engine.destroy() } }; val rest = ByteArray(1 shl 16)
            while (gone.isAlive) { runCatching { Os.read(fd, rest, 0, rest.size) }; gone.join(5) }
            Os.close(fd); pipe.delete(); voice.release(); recogniser.release()
        }
    }
    private fun write(voice: Vad, recogniser: OfflineRecognizer) {
        while (alive && !voice.empty()) {
            val part = voice.front(); voice.pop()
            val stream = recogniser.createStream(); stream.acceptWaveform(part.samples, RATE); recogniser.decode(stream); val r = recogniser.getResult(stream); stream.release()
            val text = r.text.trim()
            // The model describes noises in brackets and repeats itself on music; neither helps a viewer.
            if (text.isEmpty() || Regex("^[\\[(♪].*[\\])♪]$").matches(text) || Regex("^(.{1,12}?)\\1{4,}").containsMatchIn(text)) continue
            val lang = language ?: r.lang.filter { it in 'a'..'z' }.ifEmpty { null }
            Sentences.split(text, from + part.start.toDouble() / RATE, part.samples.size.toDouble() / RATE, lang).forEach(onCue)
        }
    }
    private fun engine(pipe: File): MPVLib {
        val m = MPVLib.create(context) ?: error("The sound of this film could not be read."); m.requestLogMessages("no")
        for ((k, v) in mapOf("config" to "no", "vid" to "no", "sid" to "no", "ao" to "pcm", "ao-pcm-file" to pipe.path, "ao-pcm-waveheader" to "no", "audio-format" to "s16", "audio-samplerate" to "$RATE", "audio-channels" to "mono", "idle" to "yes", "ytdl" to "no", "tls-verify" to "no", "cache" to "yes", "demuxer-max-bytes" to "24MiB", "start" to "%.2f".format(java.util.Locale.ROOT, from), "aid" to (track?.toString() ?: "auto"))) m.setOptionString(k, v)
        m.init()
        m.addObserver(object : MPVLib.EventObserver { override fun eventEndFile(reason: Int, error: Int) { over = true } })
        Player.setHeaders(m, media); m.command(arrayOf("loadfile", Player.address(context, media.sound ?: media.uri), "replace")); return m
    }
    private companion object { const val RATE = 16000 }
}
