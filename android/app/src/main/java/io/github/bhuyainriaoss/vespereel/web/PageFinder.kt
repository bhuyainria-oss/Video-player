package io.github.bhuyainriaoss.vespereel.web

import java.net.URI

/** Reads what a page openly says about its video. The same rules as in the desktop app. It does not touch copy protection. */
object PageFinder {
    data class Found(val title: String, val list: List<String>, val frames: List<String>)
    private val I = RegexOption.IGNORE_CASE
    private fun plain(s: String) = s.replace("&amp;", "&").replace("&quot;", "\"").replace(Regex("&#0?39;|&apos;"), "'").replace("&lt;", "<").replace("&gt;", ">").trim()
    private fun attributes(tag: String) = Regex("([\\w:-]+)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))").findAll(tag).associate { m -> m.groupValues[1].lowercase() to plain(m.groupValues.drop(2).firstOrNull { it.isNotEmpty() } ?: "") }
    private val kinds = listOf(Regex("\\.m3u8(\\?|#|$)|mpegurl", I) to 40, Regex("\\.mpd(\\?|#|$)|dash\\+xml", I) to 35, Regex("\\.(mp4|m4v|webm|mov)(\\?|#|$)|^video/", I) to 30, Regex("\\.(mp3|m4a|ogg|opus)(\\?|#|$)|^audio/", I) to 5)

    fun find(html: String, pageUrl: String): Found {
        val root = Regex("<base\\b[^>]*>", I).find(html)?.let { attributes(it.value)["href"] }?.let { join(pageUrl, it) } ?: pageUrl
        val found = LinkedHashMap<String, Double>()
        fun add(raw: String?, score: Double, type: String = "") {
            if (raw.isNullOrBlank() || Regex("^(blob|data|javascript|about):", I).containsMatchIn(raw)) return
            val url = join(root, raw) ?: return; if (!url.startsWith("http")) return
            val k = kinds.filter { (r, _) -> r.containsMatchIn(url) || r.containsMatchIn(type) }.maxOfOrNull { it.second } ?: return
            var s = score + k; Regex("(\\d{3,4})p\\b|[x_/-](\\d{3,4})\\.(?:mp4|m3u8)", I).find(url)?.let { s += minOf(12.0, it.groupValues.drop(1).first { g -> g.isNotEmpty() }.toInt() / 180.0) }
            if (Regex("\\b(ads?|advert|preroll|vast|trailer|teaser|preview|sample|thumb|sprite|hover)\\b", I).containsMatchIn(url)) s -= 35
            if ((found[url] ?: -1e9) < s) found[url] = s
        }
        val metas = Regex("<meta\\b[^>]*>", I).findAll(html).map { attributes(it.value) }.toList()
        fun meta(vararg names: String) = metas.filter { (it["property"] ?: it["name"] ?: it["itemprop"] ?: "").lowercase() in names }.mapNotNull { it["content"] }
        for (m in Regex("\"contentUrl\"\\s*:\\s*\"([^\"]+)\"").findAll(html)) add(m.groupValues[1].replace("\\/", "/"), 45.0)
        meta("og:video:secure_url", "og:video:url", "og:video", "twitter:player:stream", "contenturl").forEach { add(it, 40.0) }
        for (m in Regex("<(video|audio)\\b[^>]*>(?:([\\s\\S]*?)</\\1>)?", I).findAll(html)) {
            val a = attributes(m.value.substringBefore('>') + ">"); add(a["src"] ?: a["data-src"], 42.0, "video/mp4")
            for (s in Regex("<source\\b[^>]*>", I).findAll(m.groupValues[2])) { val x = attributes(s.value); add(x["src"] ?: x["data-src"], 42.0 + (Regex("\\d+").find(x["res"] ?: x["size"] ?: x["label"] ?: "")?.value?.toIntOrNull() ?: 0) / 200.0, x["type"] ?: "") }
        }
        // Many players keep the address inside a script, with its slashes escaped.
        val open = html.replace(Regex("\\\\u002[fF]"), "/").replace("\\u0026", "&").replace("\\/", "/")
        for (m in Regex("(?:https?:)?//[^\\s\"'<>\\\\()]+?\\.(?:m3u8|mpd|mp4|webm)(?:\\?[^\\s\"'<>\\\\()]*)?", I).findAll(open)) add(plain(m.value), 10.0)
        val frames = Regex("<iframe\\b[^>]*>", I).findAll(html).map { attributes(it.value) }.mapNotNull { it["src"]?.ifEmpty { null } ?: it["data-src"] }.mapNotNull { join(root, it) }.filter { it.startsWith("http") }.distinct().toList()
        val title = meta("og:title", "twitter:title").firstOrNull() ?: plain(Regex("<title[^>]*>([\\s\\S]*?)</title>", I).find(html)?.groupValues?.get(1) ?: "")
        return Found(title.replace(Regex("\\s+"), " ").take(200), found.entries.sortedByDescending { it.value }.map { it.key }, frames)
    }
    private fun join(base: String, to: String): String? = runCatching { URI(base).resolve(to.trim().replace(" ", "%20").replace("|", "%7C")).toString() }.getOrNull()
}
