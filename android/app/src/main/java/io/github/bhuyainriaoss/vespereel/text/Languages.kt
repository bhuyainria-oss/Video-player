package io.github.bhuyainriaoss.vespereel.text

import java.text.BreakIterator
import java.util.Locale

/** One subtitle: from [start] to [end], in seconds. */
data class Cue(val start: Double, val end: Double, val text: String, val lang: String? = null)

object Languages {
    /** What the listening models know, in Whisper's codes. */
    val spoken = ("ar az bg bn bs ca cs da de el en es et fa fi fr gl gu he hi hr hu hy id is it ja ka kk km kn ko lt lv mk ml mn mr ms my " +
        "ne nl no pa pl ps pt ro ru si sk sl sq sr sv sw ta te th tl tr uk ur uz vi zh").split(" ")

    /** These have a listening model of their own, which is much better at them than the general ones of its size. */
    val east = setOf("ja", "ko", "zh")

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
            if (o != null && !starts && o.parts.size < 4 && o.text.length + text.length < 200) {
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

    fun ends(text: String) = end.containsMatchIn(text)

    /**
     * What was heard in one stretch of speech becomes several subtitles of at most two short rows, broken between
     * words and best at a comma. [at] tells when a share (0 to 1) of the text was spoken.
     */
    fun split(text: String, start: Double, length: Double, lang: String?, at: (Double) -> Double = { it * length }): List<Cue> {
        val spaceless = lang in Languages.tight || (!text.contains(' ') && text.length > 24)
        val most = if (!spaceless) 80 else if (lang == "th") 60 else 32
        val words = if (!spaceless) text.split(Regex("\\s+")) else {
            val b = BreakIterator.getWordInstance(Locale.forLanguageTag(lang ?: "ja")).apply { setText(text) }; val out = mutableListOf<String>(); var a = b.first(); var z = b.next()
            while (z != BreakIterator.DONE) { out += text.substring(a, z); a = z; z = b.next() }; out
        }
        val parts = mutableListOf<String>(); val cur = StringBuilder()
        fun push() { if (cur.isNotBlank()) parts += cur.toString().trim(); cur.clear() }
        for (w in words) {
            if (cur.isNotEmpty() && cur.length + w.length + 1 > most && !Regex("^[、。，！？,.!?]").containsMatchIn(w)) push()
            if (!spaceless && cur.isNotEmpty()) cur.append(' ')
            cur.append(w)
            if ((Regex("[.!?…。！？।؟][\"”»'」』]?$").containsMatchIn(w) && cur.length > (if (spaceless) 5 else 12)) || (Regex("[,;:،、，]$").containsMatchIn(w) && cur.length > most * .55)) push()
        }
        push()
        if (parts.size > 1 && parts.last().length < most * .12 && parts[parts.size - 2].length + parts.last().length < most * 1.25) { val last = parts.removeAt(parts.size - 1); parts[parts.size - 1] += (if (spaceless) "" else " ") + last }
        val total = parts.sumOf { it.length }.coerceAtLeast(1); var done = 0
        return parts.map { p -> val a = at(done.toDouble() / total); done += p.length; val b = at(done.toDouble() / total); Cue(start + a, start + maxOf(b, a + .6) + (if (done == total) .25 else 0.0), wrap(p, lang), lang) }
    }
}

/** Makes sense of what the listening models write. The same rules as in the desktop app. */
object Heard {
    private class Script(val code: String, letters: String, val others: Set<String> = emptySet()) { val seen = Regex("[$letters]") }
    private val scripts = listOf(
        Script("ja", "\\u3040-\\u30ff"), Script("ko", "\\uac00-\\ud7af"), Script("bn", "\\u0980-\\u09ff"), Script("th", "\\u0e00-\\u0e7f"), Script("km", "\\u1780-\\u17ff"), Script("my", "\\u1000-\\u109f"),
        Script("ta", "\\u0b80-\\u0bff"), Script("te", "\\u0c00-\\u0c7f"), Script("gu", "\\u0a80-\\u0aff"), Script("kn", "\\u0c80-\\u0cff"), Script("ml", "\\u0d00-\\u0d7f"), Script("pa", "\\u0a00-\\u0a7f"),
        Script("he", "\\u0590-\\u05ff"), Script("el", "\\u0370-\\u03ff"), Script("ka", "\\u10a0-\\u10ff"), Script("hy", "\\u0530-\\u058f"), Script("hi", "\\u0900-\\u097f", setOf("mr", "ne")),
        Script("ar", "\\u0600-\\u06ff", setOf("fa", "ur", "ps")), Script("ru", "\\u0400-\\u04ff", setOf("uk", "bg", "sr", "mk", "be", "kk", "uz", "az", "bs")), Script("zh", "\\u4e00-\\u9fff", setOf("ja")),
    )
    /** The writing itself tells more than the model's guess: a line with kana is Japanese, whatever the label says. */
    fun language(text: String, label: String): String {
        val guess = if (label == "yue") "zh" else label
        for (s in scripts) if (s.seen.containsMatchIn(text)) return if (guess in s.others) guess else s.code
        return if (guess !in setOf("sr", "uz", "az", "bs") && scripts.any { it.code == guess || guess in it.others }) "" else guess
    }
    private const val WIDE = "\\u3000-\\u9fff\\uff00-\\uffef"
    /** Removes what models invent on music and noise: endless repeats, and descriptions in brackets. Empty if nothing is left. */
    fun clean(raw: String): String {
        val text = raw.replace(Regex("<\\|[^|]*\\|>"), "").replace(Regex("(?<=[${WIDE}0-9]) +(?=[$WIDE])|(?<=[$WIDE]) +(?=[0-9])"), "").trim()
        val once = text.replace(Regex("(?s)(.{1,12}?)\\1{4,}"), "$1").trim()
        return if (once.length < text.length * .5 || Regex("(?s)^[\\[(♪（【].*[\\])♪）】]$").matches(once) || once.none { it.isLetterOrDigit() }) "" else once
    }
    /** Weighs the guesses by length; once one language is clearly ahead, it is certain. */
    class Vote { private val votes = HashMap<String, Double>(); private var sum = 0.0; var certain: String? = null; private set
        fun add(guess: String, seconds: Double): String? {
            certain?.let { return it }; if (guess.isNotEmpty()) { votes[guess] = (votes[guess] ?: 0.0) + seconds; sum += seconds }
            val best = votes.maxByOrNull { it.value } ?: return null
            if (sum >= (if (best.key in setOf("ja", "ko", "th", "bn", "he", "el")) 4 else 12) && best.value / sum >= .7) certain = best.key
            return best.key
        } }
}

object SubtitleFile {
    private fun stamp(t: Double): String {
        val ms = Math.round(t.coerceAtLeast(0.0) * 1000)
        return "%02d:%02d:%02d,%03d".format(Locale.ROOT, ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000)
    }
    fun srt(cues: List<Cue>) = cues.sortedBy { it.start }.mapIndexed { i, c -> "${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n" }.joinToString("\n")
}
