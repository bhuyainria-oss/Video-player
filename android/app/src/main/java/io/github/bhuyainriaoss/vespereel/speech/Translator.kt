package io.github.bhuyainriaoss.vespereel.speech

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import io.github.bhuyainriaoss.vespereel.text.Languages
import io.github.bhuyainriaoss.vespereel.text.Sentences
import io.github.bhuyainriaoss.vespereel.text.Tokenizer
import java.io.File
import java.nio.FloatBuffer
import java.nio.LongBuffer

/** Translates on the phone itself. Use from one background thread. */
class Translator(dir: File) : AutoCloseable {
    private val env = OrtEnvironment.getEnvironment()
    private val tokens = Tokenizer(File(dir, "tokenizer.json"))
    private val options = OrtSession.SessionOptions().apply { setIntraOpNumThreads((Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 4)) }
    private val encoder = env.createSession(File(dir, "encoder.onnx").path, options)
    private val decoder = env.createSession(File(dir, "decoder.onnx").path, options)

    fun lines(lines: List<String>, from: String, to: String): List<String> {
        val a = Languages.translator[from]; val b = Languages.translator.getValue(to)
        if (a == null || from == to) return lines // a language it does not know is shown as it is
        val groups = Sentences.group(lines)
        return Sentences.spread(lines.size, groups, groups.map { one(it.text, a, b) }, to)
    }
    private fun ints(v: LongArray, vararg shape: Long) = OnnxTensor.createTensor(env, LongBuffer.wrap(v), shape)
    private fun one(text: String, from: String, to: String): String {
        val ids = (listOf(START, tokens.id("<src=$from>"), tokens.id("<tgt=$to>")) + tokens.encode(text).take(180) + END).map { it.toLong() }.toLongArray()
        val n = ids.size.toLong(); val out = ArrayList<Int>(); val limit = minOf(200, ids.size * 3 + 12)
        ints(LongArray(ids.size) { 1 }, 1, n).use { mask ->
            ints(ids, 1, n).use { t -> encoder.run(mapOf("tokens" to t, "attention_mask" to mask)) }.use { cross ->
                val ck = cross["n_layer_cross_k"].get() as OnnxTensor; val cv = cross["n_layer_cross_v"].get() as OnnxTensor
                val empty = List(2) { OnnxTensor.createTensor(env, FloatBuffer.allocate(6 * 512 * 256), longArrayOf(6, 1, 1, 512, 256)) }
                var before: OrtSession.Result? = null; var k = empty[0]; var v = empty[1]; var id = START
                try {
                    for (i in 0 until limit) {
                        val r = ints(longArrayOf(id.toLong()), 1, 1).use { t -> ints(longArrayOf(i.toLong()), 1).use { at ->
                            decoder.run(mapOf("tokens" to t, "in_n_layer_self_k_cache" to k, "in_n_layer_self_v_cache" to v, "n_layer_cross_k" to ck, "n_layer_cross_v" to cv, "attention_mask" to mask, "offset" to at)) } }
                        before?.close(); before = r
                        k = r["out_n_layer_self_k_cache"].get() as OnnxTensor; v = r["out_n_layer_self_v_cache"].get() as OnnxTensor
                        val score = (r["logits"].get() as OnnxTensor).floatBuffer; var best = 0; var top = Float.NEGATIVE_INFINITY
                        for (j in 0 until score.remaining()) { val x = score.get(j); if (x > top) { top = x; best = j } }
                        if (best == END) break
                        out += best; id = best
                    }
                } finally { before?.close(); empty.forEach { it.close() } }
            }
        }
        return tokens.decode(out).trim()
    }
    override fun close() { encoder.close(); decoder.close(); options.close() }
    private companion object { const val START = 2; const val END = 1 }
}
