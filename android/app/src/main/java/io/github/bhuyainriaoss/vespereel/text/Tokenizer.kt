package io.github.bhuyainriaoss.vespereel.text

import java.io.File
import java.io.Reader

/** Turns text into the numbers the translator works with, and back. Reads the model's own tokenizer.json. */
class Tokenizer(file: File) {
    private val ids = HashMap<String, Int>(300_000)
    private val names: Array<String?>
    private val rank = HashMap<Long, Int>(520_000)
    private val joined = HashMap<Long, Int>(520_000)
    private val special = HashMap<String, Int>()
    private val bytes: IntArray

    init {
        file.bufferedReader().use { r -> Json(r).read() }
        names = arrayOfNulls(maxOf(ids.values.max(), special.values.max()) + 1)
        for ((k, v) in ids) names[v] = k
        bytes = IntArray(256) { ids["<0x%02X>".format(it)] ?: -1 }
    }

    fun id(token: String) = special[token] ?: ids[token] ?: error("Unknown token $token")

    fun encode(text: String): List<Int> {
        val s = text.replace(' ', '\u2581')
        val parts = ArrayList<Int>(s.length)
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i); val n = Character.charCount(cp); val c = s.substring(i, i + n); i += n
            val known = ids[c]
            if (known != null) parts += known else c.toByteArray().forEach { b -> parts += bytes[b.toInt() and 255].takeIf { it >= 0 } ?: UNKNOWN }
        }
        // Join the pair that was learned first, again and again.
        while (parts.size > 1) {
            var best = Int.MAX_VALUE; var at = -1
            for (k in 0 until parts.size - 1) { val r = rank[key(parts[k], parts[k + 1])] ?: continue; if (r < best) { best = r; at = k } }
            if (at < 0) break
            parts[at] = joined.getValue(key(parts[at], parts[at + 1])); parts.removeAt(at + 1)
        }
        return parts
    }

    fun decode(tokens: List<Int>): String {
        val out = java.io.ByteArrayOutputStream()
        for (t in tokens) {
            val n = names.getOrNull(t) ?: continue
            if (n.length == 6 && n.startsWith("<0x")) out.write(n.substring(3, 5).toInt(16)) else if (t > UNKNOWN) out.write(n.replace('\u2581', ' ').toByteArray())
        }
        return out.toString("UTF-8")
    }

    private fun key(a: Int, b: Int) = (a.toLong() shl 32) or b.toLong()

    /** The file is 15 MB, so it is read as a stream and only the three lists that matter are kept. */
    private inner class Json(private val r: Reader) {
        private var c = r.read()
        private fun space() { while (c >= 0 && c <= 32) c = r.read() }
        private fun eat(x: Char) { space(); check(c == x.code) { "Broken tokenizer file" }; c = r.read() }
        private fun string(): String {
            eat('"'); val s = StringBuilder()
            while (c != '"'.code) {
                if (c == '\\'.code) {
                    c = r.read()
                    when (c.toChar()) {
                        'n' -> s.append('\n'); 't' -> s.append('\t'); 'r' -> s.append('\r'); 'b' -> s.append('\b'); 'f' -> s.append('\u000c')
                        'u' -> s.append(String(CharArray(4) { r.read().toChar() }).toInt(16).toChar())
                        else -> s.append(c.toChar())
                    }
                } else s.append(c.toChar())
                check(c >= 0); c = r.read()
            }
            c = r.read(); return s.toString()
        }
        private fun word(): String { space(); val s = StringBuilder(); while (c > 32 && c != ','.code && c != '}'.code && c != ']'.code) { s.append(c.toChar()); c = r.read() }; return s.toString() }
        private fun each(open: Char, close: Char, item: () -> Unit) { eat(open); space(); while (c != close.code) { item(); space(); if (c == ','.code) { c = r.read(); space() } }; c = r.read() }
        private fun skip() { space(); when (c.toChar()) { '"' -> string(); '{' -> each('{', '}') { string(); eat(':'); skip() }; '[' -> each('[', ']') { skip() }; else -> word() } }
        fun read() = each('{', '}') {
            when (string().also { eat(':') }) {
                "added_tokens" -> each('[', ']') { var id = -1; var name = ""; each('{', '}') { when (string().also { eat(':') }) { "id" -> id = word().toInt(); "content" -> name = string(); else -> skip() } }; special[name] = id }
                "model" -> each('{', '}') {
                    when (string().also { eat(':') }) {
                        "vocab" -> each('{', '}') { val k = string(); eat(':'); ids[k] = word().toInt() }
                        "merges" -> { var n = 0; each('[', ']') { var a = ""; var b = ""; each('[', ']') { if (a.isEmpty()) a = string() else b = string() }
                            val x = ids[a]; val y = ids[b]; val z = ids[a + b]; if (x != null && y != null && z != null) { rank[key(x, y)] = n; joined[key(x, y)] = z }; n++ } }
                        else -> skip()
                    }
                }
                else -> skip()
            }
        }
    }
    private companion object { const val UNKNOWN = 3 }
}
