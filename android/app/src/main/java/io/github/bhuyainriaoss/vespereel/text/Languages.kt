package io.github.bhuyainriaoss.vespereel.text

import java.util.Locale

/** One subtitle: from [start] to [end], in seconds. */
data class Cue(val start: Double, val end: Double, val text: String, val lang: String? = null)

object Languages {
    /** What the listening models know, in Whisper's codes. */
    val spoken = ("ar az bg bn bs ca cs da de el en es et fa fi fr gl gu he hi hr hu hy id is it ja ka kk km kn ko lt lv mk ml mn mr ms my " +
        "ne nl no pa pl ps pt ro ru si sk sl sq sr sv sw ta te th tl tr uk ur uz vi zh").split(" ")

    /** What the translator goes between, in any direction, with the names it uses for them. */
    val translator = mapOf(
        "ar" to "arb_Arab", "bn" to "ben_Beng", "cs" to "ces_Latn", "de" to "deu_Latn", "en" to "eng_Latn", "es" to "spa_Latn",
        "fa" to "pes_Arab", "fr" to "fra_Latn", "gu" to "guj_Gujr", "he" to "heb_Hebr", "hi" to "hin_Deva", "id" to "ind_Latn",
        "it" to "ita_Latn", "ja" to "jpn_Jpan", "km" to "khm_Khmr", "ko" to "kor_Hang", "mr" to "mar_Deva", "ms" to "zsm_Latn",
        "my" to "mya_Mymr", "nl" to "nld_Latn", "pl" to "pol_Latn", "pt" to "por_Latn", "ru" to "rus_Cyrl", "ta" to "tam_Taml",
        "te" to "tel_Telu", "th" to "tha_Thai", "tl" to "tgl_Latn", "tr" to "tur_Latn", "uk" to "ukr_Cyrl", "ur" to "urd_Arab",
        "vi" to "vie_Latn", "zh" to "zho_Hans", "zh-hant" to "zho_Hant",
    )
    private val long = mapOf(
        "eng" to "en", "deu" to "de", "ger" to "de", "fra" to "fr", "fre" to "fr", "spa" to "es", "ita" to "it", "ben" to "bn", "hin" to "hi",
        "jpn" to "ja", "kor" to "ko", "zho" to "zh", "chi" to "zh", "rus" to "ru", "ara" to "ar", "por" to "pt", "tur" to "tr", "nld" to "nl",
        "dut" to "nl", "pol" to "pl", "ukr" to "uk", "urd" to "ur", "fas" to "fa", "per" to "fa", "vie" to "vi", "tha" to "th", "tam" to "ta",
        "tel" to "te", "ces" to "cs", "cze" to "cs", "swe" to "sv", "dan" to "da", "nor" to "no", "fin" to "fi", "ell" to "el", "gre" to "el",
        "heb" to "he", "ind" to "id", "ron" to "ro", "rum" to "ro", "hun" to "hu",
    )

    /** Two letters for whatever a file calls its language, or null. */
    fun short(tag: String?): String? {
        val t = tag?.lowercase()?.takeIf { it.isNotBlank() && it != "und" } ?: return null
        return long[t] ?: t.take(2)
    }

    fun name(code: String?): String = when (code) {
        null -> "Unknown language"
        "zh" -> "Chinese, simplified"
        "zh-hant" -> "Chinese, traditional"
        else -> Locale.forLanguageTag(code).getDisplayLanguage(Locale.ENGLISH).ifBlank { code }
    }

    /** Languages written without spaces between words. */
    val tight = setOf("zh", "zh-hant", "ja", "th", "km", "my")
}

/** Subtitle lines as a translator should see them. The same rules as in the desktop app. */
object Sentences {
    class Part(val line: Int, val share: Int)
    class Group(var text: String, val parts: MutableList<Part>, val dash: Boolean)

    private val dash = Regex("^\\s*[-–—]\\s*")
    private val end = Regex("[.!?…。！？।॥؟♪:)\\]\"”»]\\s*$")

    /** A sentence that runs over two or three subtitles is translated as one. Two speakers in one subtitle are kept apart. */
    fun group(lines: List<String>): List<Group> {
        val out = mutableListOf<Group>()
        var open: Group? = null
        lines.forEachIndexed { n, raw ->
            val rows = raw.replace(Regex("<[^>]*>"), "").split("\n").map { it.trim() }.filter { it.isNotEmpty() }
            if (rows.isEmpty()) { open = null; return@forEachIndexed }
            if (rows.count { dash.containsMatchIn(it) } > 1) {
                for (r in rows) {
                    if (dash.containsMatchIn(r) || out.isEmpty()) out += Group(r.replace(dash, ""), mutableListOf(Part(n, 1)), true) else out.last().text += " $r"
                }
                open = null
                return@forEachIndexed
            }
            val starts = dash.containsMatchIn(rows[0])
            val text = rows.joinToString(" ").replace(dash, "")
            val o = open
            if (o != null && !starts && o.parts.size < 3 && o.text.length + text.length < 200) {
                o.text += " $text"; o.parts += Part(n, text.length)
            } else {
                open = Group(text, mutableListOf(Part(n, text.length)), starts).also { out += it }
            }
            if (end.containsMatchIn(text)) open = null
        }
        return out
    }

    /** Breaks a long subtitle into two rows of about the same length. */
    fun wrap(text: String, to: String?): String {
        val wide = text.any { it in '\u3000'..'\u9fff' || it in '\uac00'..'\ud7af' }
        if (text.length <= (if (wide) 20 else 42)) return text
        val mid = text.length / 2.0
        val spot = (1 until text.length - 1).filter { if (to in Languages.tight) text[it - 1] in "、。，！？ " else text[it] == ' ' }.minByOrNull { Math.abs(it - mid) }
            ?: if (wide) Math.ceil(mid).toInt() else return text
        return text.substring(0, spot).trim() + "\n" + text.substring(spot).trim()
    }

    /** Puts translated sentences back into as many subtitles as there were. */
    fun spread(count: Int, groups: List<Group>, translated: List<String>, to: String): List<String> {
        val rows = List(count) { mutableListOf<String>() }
        groups.forEachIndexed { i, g ->
            val text = translated[i].trim()
            if (g.parts.size == 1) {
                if (text.isNotEmpty()) rows[g.parts[0].line] += if (g.dash) "- $text" else wrap(text, to)
                return@forEachIndexed
            }
            val tight = to in Languages.tight
            val words = if (tight) text.map { it.toString() } else text.split(Regex("\\s+"))
            val glue = if (tight) "" else " "
            val length = words.joinToString(glue).length
            val total = g.parts.sumOf { it.share }
            var used = 0
            var sum = 0
            g.parts.forEachIndexed { k, p ->
                sum += p.share
                val goal = sum.toDouble() / total * length
                val left = g.parts.size - 1 - k
                val mine = mutableListOf<String>()
                while (used < words.size - left && (left == 0 || mine.isEmpty() || words.take(used).joinToString(glue).length + words[used].length / 2.0 <= goal)) mine += words[used++]
                if (mine.isNotEmpty()) rows[p.line] += wrap(mine.joinToString(glue), to)
            }
        }
        return rows.map { it.joinToString("\n") }
    }

    /** What was heard in one stretch of speech becomes several subtitles of at most two short rows. */
    fun split(text: String, start: Double, length: Double, lang: String?): List<Cue> {
        val spaced = text.contains(' ') || text.length < 24
        val parts = mutableListOf<String>()
        val cur = StringBuilder()
        fun push() { if (cur.isNotBlank()) parts += cur.toString().trim(); cur.clear() }
        for (w in if (spaced) text.split(Regex("\\s+")) else text.map { it.toString() }) {
            if (cur.isNotEmpty() && cur.length + w.length + 1 > (if (spaced) 80 else 30)) push()
            if (spaced && cur.isNotEmpty()) cur.append(' ')
            cur.append(w)
            if ((Regex("[.!?…。！？][\"”»']?$").containsMatchIn(w) && cur.length > 12) || (Regex("[,;:،、，]$").containsMatchIn(w) && cur.length > (if (spaced) 48 else 18))) push()
        }
        push()
        val total = parts.sumOf { it.length }.coerceAtLeast(1)
        var t = start
        return parts.map { p -> val d = length * p.length / total; Cue(t, t + d + 0.15, wrap(p, lang), lang).also { t += d } }
    }
}

object SubtitleFile {
    private fun stamp(t: Double): String {
        val ms = Math.round(t.coerceAtLeast(0.0) * 1000)
        return "%02d:%02d:%02d,%03d".format(Locale.ROOT, ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000)
    }
    fun srt(cues: List<Cue>) = cues.sortedBy { it.start }.mapIndexed { i, c -> "${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n" }.joinToString("\n")
}
