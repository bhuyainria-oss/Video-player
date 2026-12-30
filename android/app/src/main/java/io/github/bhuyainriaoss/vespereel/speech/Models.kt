package io.github.bhuyainriaoss.vespereel.speech

import android.content.Context
import io.github.bhuyainriaoss.vespereel.text.Languages
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** The parts for listening and translating. They are large, so they are downloaded when first needed and checked against a known sum. */
class Models(private val context: Context) {
    class Model(val id: String, val label: String, val detail: String, val mb: Int, val tag: String, val pack: String, val keep: List<String>, val sha256: String)
    data class Progress(val model: String, val step: Int, val of: Int, val part: Float, val unpacking: Boolean)

    val dir = File(context.noBackupFilesDir, "speech")
    val voice = File(dir, "silero_vad.onnx")
    val progress = MutableStateFlow<Progress?>(null)
    private val one = Mutex()

    fun folder(id: String) = File(dir, all.getValue(id).pack)
    fun ready(id: String): Boolean { val m = all.getValue(id); return (id == TRANSLATE || voice.exists()) && m.keep.all { File(folder(id), it).exists() } }
    fun missing(ids: List<String>) = ids.filter { !ready(it) }.map { all.getValue(it) }
    fun remove(id: String) { folder(id).deleteRecursively() }

    suspend fun get(ids: List<String>) = one.withLock {
        withContext(Dispatchers.IO) {
            val list = missing(ids); if (list.isEmpty()) return@withContext
            dir.mkdirs(); val need = list.sumOf { it.mb } * 2_600_000L
            if (dir.usableSpace < need) error("There is not enough free space. About ${need / 1_000_000} MB are needed.")
            try {
                list.forEachIndexed { i, m ->
                    fun tell(p: Float, unpacking: Boolean = false) { progress.value = Progress(m.id, i + 1, list.size, p, unpacking) }
                    tell(0f)
                    if (m.id != TRANSLATE && !voice.exists()) fetch("asr-models/silero_vad.onnx", voice, VOICE_SUM) {}
                    val pack = File(dir, "${m.id}.tar.bz2"); fetch("${m.tag}/${m.pack}.tar.bz2", pack, m.sha256) { tell(it) }
                    val fresh = File(dir, "${m.id}.new").apply { deleteRecursively(); mkdirs() }; val size = pack.length().toFloat(); val count = Counting(pack.inputStream())
                    tell(0f, true)
                    TarArchiveInputStream(BZip2CompressorInputStream(count.buffered(1 shl 16), true)).use { tar ->
                        while (true) {
                            val e = tar.nextEntry ?: break; val name = File(e.name).name
                            if (e.isDirectory || name !in m.keep) continue
                            File(fresh, name).outputStream().use { out -> val b = ByteArray(1 shl 16); while (true) { ensureActive(); val n = tar.read(b); if (n < 0) break; out.write(b, 0, n); tell(count.read / size, true) } }
                        }
                    }
                    pack.delete(); folder(m.id).deleteRecursively(); check(fresh.renameTo(folder(m.id))) { "The download could not be saved." }
                }
            } finally { progress.value = null }
        }
    }
    private suspend fun fetch(path: String, to: File, sum: String, tell: (Float) -> Unit) = withContext(Dispatchers.IO) {
        val c = URL("https://github.com/k2-fsa/sherpa-onnx/releases/download/$path").openConnection() as HttpURLConnection; c.connectTimeout = 15000; c.readTimeout = 30000
        if (c.responseCode != 200) error("The download did not start (${c.responseCode}). Try again later.")
        val total = c.contentLengthLong; val hash = MessageDigest.getInstance("SHA-256"); val part = File(to.path + ".part"); var got = 0L
        try {
            c.inputStream.use { i -> part.outputStream().use { o -> val b = ByteArray(1 shl 16); while (true) { ensureActive(); val n = i.read(b); if (n < 0) break; hash.update(b, 0, n); o.write(b, 0, n); got += n; if (total > 0) tell(got.toFloat() / total) } } }
            check(hash.digest().joinToString("") { "%02x".format(it) } == sum) { "The download was damaged. Try again." }
            check(part.renameTo(to)) { "The download could not be saved." }
        } finally { part.delete() }
    }
    private class Counting(private val i: InputStream) : InputStream() { var read = 0L; override fun read() = i.read().also { if (it >= 0) read++ }; override fun read(b: ByteArray, o: Int, l: Int) = i.read(b, o, l).also { if (it > 0) read += it }; override fun close() = i.close() }

    companion object {
        const val TRANSLATE = "translate"
        const val EAST = "east"
        /** The best model for a language at the accuracy that was chosen. */
        fun listener(spoken: String?, accuracy: String) = if (spoken in Languages.east && accuracy != "turbo") EAST else accuracy
        private const val VOICE_SUM = "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"
        private fun whisper(id: String, label: String, detail: String, mb: Int, sum: String) = Model(id, label, detail, mb, "asr-models", "sherpa-onnx-whisper-$id", listOf("$id-encoder.int8.onnx", "$id-decoder.int8.onnx", "$id-tokens.txt"), sum)
        val all = listOf(
            whisper("tiny", "Fast", "Good for clear speech in common languages.", 111, "c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1"),
            whisper("base", "Balanced", "Fewer mistakes than Fast.", 197, "911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de"),
            whisper("turbo", "Most accurate", "By far the best for difficult sound, but only for fast phones with 8 GB of memory or more.", 538, "b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22"),
            Model(EAST, "Japanese, Korean and Chinese", "Made for these languages: far fewer mistakes, and faster.", 163, "asr-models", "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17", listOf("model.int8.onnx", "tokens.txt", "LICENSE", "README.md"), "7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e"),
            Model(TRANSLATE, "Translator", "Goes between 33 languages in any direction.", 403, "mt-models", "sherpa-onnx-voxnexus-mt-0.6b-int4", listOf("encoder.onnx", "decoder.onnx", "shared_weights.data", "tokenizer.json", "LICENSE", "NOTICE", "GEMMA_TERMS"), "61e4beb2d6ab530a2eccbf47c247e3a1f8a199c58eaf7e9b8367cf6ffbec513c"),
        ).associateBy { it.id }
    }
}
