package io.github.bhuyainriaoss.vespereel.web

import android.content.Context
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import io.github.bhuyainriaoss.vespereel.app
import io.github.bhuyainriaoss.vespereel.library.Media
import io.github.bhuyainriaoss.vespereel.library.WebSubtitle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** From an address to something that can be played: a direct link, a video a page openly names, or whatever yt-dlp finds. */
class WebVideo(private val context: Context) {
    private val prefs = context.getSharedPreferences("web", Context.MODE_PRIVATE)
    private val lock = Any()
    private fun tool() = synchronized(lock) { YoutubeDL.getInstance().apply { init(context) } }

    val version: String? get() = runCatching { tool().versionName(context) ?: tool().version(context) }.getOrNull()
    /** yt-dlp changes whenever sites do, so it is brought up to date by itself once a day. */
    suspend fun update(): String? = withContext(Dispatchers.IO) { synchronized(lock) { YoutubeDL.getInstance().apply { init(context) }.updateYoutubeDL(context, YoutubeDL.UpdateChannel.STABLE) }; prefs.edit().putLong("checked", System.currentTimeMillis()).apply(); version }
    private fun age() = System.currentTimeMillis() - prefs.getLong("checked", 0)

    suspend fun resolve(address: String): Media = withContext(Dispatchers.IO) {
        val url = Regex("[a-z][a-z0-9+.-]+://\\S+", RegexOption.IGNORE_CASE).find(address)?.value ?: "https://${address.trim()}"
        val u = runCatching { java.net.URI(url) }.getOrNull(); val host = u?.host ?: error("This does not look like an address.")
        val name = u.path?.substringAfterLast('/')?.substringBeforeLast('.')?.ifBlank { null } ?: host
        val plain = Media(url, name, page = url)
        if (u.scheme?.lowercase() !in setOf("http", "https") || MEDIA.containsMatchIn(u.path ?: "")) return@withContext plain
        if (PROTECTED.containsMatchIn(host)) error("Videos on this site are copy protected, so they only play on the site itself or in its app.")
        if (!SITES.containsMatchIn(host)) {
            val page = runCatching { read(url, null) }.getOrNull()
            if (page != null) { if (page.media) return@withContext plain; find(page)?.let { return@withContext it.copy(page = url, title = it.title.ifBlank { name }) } }
        }
        try { ask(url) } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            // When a site has changed, the newest yt-dlp usually knows about it already.
            val before = version; if (age() > 3600000 && runCatching { update() }.getOrNull().let { it != null && it != before }) runCatching { ask(url) }.getOrElse { error(friendly(it.message ?: "")) } else error(friendly(e.message ?: ""))
        }.also { if (age() > 86400000) context.app.scope.launch { runCatching { update() } } }
    }
    private suspend fun ask(url: String): Media {
        val h = context.app.settings.webHeight.now
        val r = YoutubeDLRequest(url).addOption("-J").addOption("--no-playlist").addOption("--no-warnings").addOption("-f", "bv*[height<=$h]+ba/b[height<=$h]/bv*+ba/b")
        val out = runInterruptible { tool().execute(r).out }; return fromYtDlp(JSONObject(out.substring(out.indexOf('{'))), url)
    }

    class Page(val html: String, val url: String, val media: Boolean)
    private fun read(url: String, from: String?): Page? {
        val c = URL(url).openConnection() as HttpURLConnection; c.connectTimeout = 8000; c.readTimeout = 10000; c.setRequestProperty("User-Agent", UA); c.setRequestProperty("Accept-Language", "en,de;q=0.7"); from?.let { c.setRequestProperty("Referer", it) }
        try {
            val type = c.contentType ?: ""; if (Regex("^(video|audio)/|mpegurl|dash\\+xml", RegexOption.IGNORE_CASE).containsMatchIn(type)) return Page("", c.url.toString(), true)
            if (c.responseCode !in 200..299 || !type.contains("html")) return null
            val b = java.io.ByteArrayOutputStream(); c.inputStream.use { i -> val a = ByteArray(1 shl 15); while (b.size() < 6_000_000) { val n = i.read(a); if (n < 0) break; b.write(a, 0, n) } }
            return Page(b.toString("UTF-8"), c.url.toString(), false)
        } finally { c.disconnect() }
    }
    private fun find(p: Page): Media? {
        val (title, list, frames) = PageFinder.find(p.html, p.url); fun make(u: String, ref: String) = Media(u, title, headers = mapOf("User-Agent" to UA, "Referer" to ref))
        list.firstOrNull()?.let { return make(it, p.url) }
        for (f in frames.take(4)) { val inner = runCatching { read(f, p.url) }.getOrNull() ?: continue; if (inner.media) return make(inner.url, p.url); PageFinder.find(inner.html, inner.url).list.firstOrNull()?.let { return make(it, inner.url) } }
        return null
    }

    companion object {
        private const val UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
        private val MEDIA = Regex("\\.(m3u8|mpd|mp4|m4v|mkv|webm|mov|mp3|m4a|flac|ogg|opus|wav|ts|avi)$", RegexOption.IGNORE_CASE)
        private val PROTECTED = Regex("(^|\\.)(netflix|disneyplus|primevideo|hbomax|max|hulu|paramountplus|peacocktv|wowtv|sky|joyn|crunchyroll|dazn)\\.(com|de|tv|co\\.uk)$|(^|\\.)tv\\.apple\\.com$", RegexOption.IGNORE_CASE)
        // Sites whose pages never name their video openly, so there is no point looking.
        private val SITES = Regex("(^|\\.)(youtube\\.com|youtu\\.be|youtube-nocookie\\.com|twitch\\.tv|tiktok\\.com|instagram\\.com|facebook\\.com|fb\\.watch|x\\.com|twitter\\.com|dailymotion\\.com|dai\\.ly|bilibili\\.com|vimeo\\.com|soundcloud\\.com|reddit\\.com)$", RegexOption.IGNORE_CASE)

        fun fromYtDlp(top: JSONObject, page: String): Media {
            var j = top; if (j.optString("_type") == "playlist") j = j.optJSONArray("entries")?.optJSONObject(0) ?: error("No video was found on this page.")
            val f = j.optJSONArray("requested_formats")?.let { a -> List(a.length()) { a.getJSONObject(it) } } ?: listOf(j)
            if (f.any { it.optBoolean("has_drm") }) error("This video is copy protected, so it only plays on its own site or app.")
            if (f[0].optString("url").isEmpty()) error("No playable video was found on this page.")
            fun picture(x: JSONObject) = x.optString("vcodec").let { it.isNotEmpty() && it != "none" }
            val v = f.find(::picture) ?: f[0]; val a = f.find { it !== v }; val h = v.optJSONObject("http_headers"); val headers = h?.keys()?.asSequence()?.associateWith { h.getString(it) }?.toMutableMap() ?: mutableMapOf()
            v.optString("cookies").split(Regex(";\\s*(?=[^=;]+=)")).filter { it.contains('=') && !Regex("^(domain|path|expires|secure|version|max-age|samesite)\\b", RegexOption.IGNORE_CASE).containsMatchIn(it) }.joinToString("; ").ifEmpty { null }?.let { headers["Cookie"] = it }
            val subs = mutableListOf<WebSubtitle>(); val spoken = j.optString("language").take(2)
            fun pick(o: JSONObject?, auto: Boolean) { for (lang in o?.keys()?.asSequence() ?: emptySequence()) {
                val list = o!!.optJSONArray(lang) ?: continue; if (lang == "live_chat" || (auto && !(lang.endsWith("-orig") || lang.take(2) == spoken))) continue
                val s = (0 until list.length()).map { list.getJSONObject(it) }.let { l -> l.find { it.optString("ext") == "vtt" } ?: l.find { it.optString("ext") == "srt" } } ?: continue
                if (!auto || subs.none { it.lang.take(2) == lang.take(2) }) subs += WebSubtitle(s.getString("url"), lang.removeSuffix("-orig"), if (auto) "Made by the site" else s.optString("name")) } }
            pick(j.optJSONObject("subtitles"), false); pick(j.optJSONObject("automatic_captions"), true)
            val title = j.optString("title").let { if (j.optString("extractor") in setOf("generic", "html5")) it.replace(Regex(" \\(\\d+\\)$"), "") else it }
            return Media(v.getString("url"), title, duration = j.optDouble("duration", 0.0).takeIf { !it.isNaN() } ?: 0.0, headers = headers, sound = a?.optString("url")?.ifEmpty { null }, subtitles = subs, by = j.optString("uploader").takeIf { it != "null" } ?: "", live = j.optBoolean("is_live"), page = page)
        }
        fun friendly(m: String): String {
            fun has(r: String) = Regex(r, RegexOption.IGNORE_CASE).containsMatchIn(m)
            return when {
                has("drm|copy protect") -> "This video is copy protected, so it only plays on its own site or app."
                has("sign in|log ?in|cookies|members[- ]only|private video|authenticat") -> "This video needs you to be signed in, which Vespereel cannot do. Watch it in your browser."
                has("not available in your (country|location)|geo") -> "This video is not available in your country."
                has("unsupported url|no video|no media|no playable") -> "No video was found on this page."
                has("unavailable|removed|does not exist|404") -> "This video is no longer available."
                has("unable to download|timed out|connection|resolve") -> "The page could not be reached. Check your connection and the address."
                else -> "This page could not be played."
            }
        }
    }
}
