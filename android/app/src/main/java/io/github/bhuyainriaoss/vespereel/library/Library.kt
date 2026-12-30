package io.github.bhuyainriaoss.vespereel.library

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.LruCache
import android.util.Size
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.coroutines.coroutineContext

/** Something that can be played: a video on the phone, a chosen file or an address. */
data class Media(
    val uri: String, val title: String, val folder: String = "", val duration: Double = 0.0, val size: Long = 0, val added: Long = 0,
    val headers: Map<String, String> = emptyMap(), val sound: String? = null, val subtitles: List<WebSubtitle> = emptyList(),
    val by: String = "", val live: Boolean = false, val page: String? = null,
) {
    /** The same film keeps its place even when the site hands out a new address every time. */
    val key get() = page ?: uri
}
data class WebSubtitle(val url: String, val lang: String, val title: String)

class Library(private val context: Context) {
    val videos = MutableStateFlow<List<Media>?>(null)

    suspend fun refresh() {
        videos.value = withContext(Dispatchers.IO) { runCatching { query() }.getOrDefault(emptyList()) }
    }
    private fun query(): List<Media> {
        val table = MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        val columns = arrayOf(MediaStore.Video.Media._ID, MediaStore.Video.Media.DISPLAY_NAME, MediaStore.Video.Media.BUCKET_DISPLAY_NAME, MediaStore.Video.Media.DURATION, MediaStore.Video.Media.SIZE, MediaStore.Video.Media.DATE_ADDED)
        val out = mutableListOf<Media>()
        context.contentResolver.query(table, columns, null, null, "${MediaStore.Video.Media.DATE_ADDED} DESC")?.use { c ->
            while (c.moveToNext()) out += Media(ContentUris.withAppendedId(table, c.getLong(0)).toString(), tidy(c.getString(1) ?: "Video"), c.getString(2) ?: "", c.getLong(3) / 1000.0, c.getLong(4), c.getLong(5))
        }
        return out
    }

    /** A file that another app or the file picker handed over. */
    fun describe(uri: Uri): Media {
        var name = uri.lastPathSegment?.substringAfterLast('/') ?: "Video"
        if (uri.scheme == "content") runCatching { context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) name = it.getString(0) ?: name } }
        return Media(uri.toString(), tidy(name))
    }

    private val pictures = object : LruCache<String, Bitmap>(24 * 1024) { override fun sizeOf(key: String, value: Bitmap) = value.byteCount / 1024 }
    private val few = Semaphore(3)
    suspend fun picture(m: Media): Bitmap? = pictures.get(m.uri) ?: few.withPermit {
        withContext(Dispatchers.IO) {
            runCatching {
                val uri = Uri.parse(m.uri)
                if (Build.VERSION.SDK_INT >= 29 && uri.authority == MediaStore.AUTHORITY) context.contentResolver.loadThumbnail(uri, Size(480, 270), null)
                else frames(m)?.use { it.at(m.duration * 0.2, 480, 270) }
            }.getOrNull()?.also { pictures.put(m.uri, it) }
        }
    }

    /** Pictures from inside a film, for the timeline. Only for files on the phone. */
    fun frames(m: Media): Frames? {
        val uri = Uri.parse(m.uri)
        if (uri.scheme != "content" && uri.scheme != "file") return null
        return runCatching { Frames(MediaMetadataRetriever().apply { setDataSource(context, uri) }) }.getOrNull()
    }

    companion object {
        private val episode = Regex("(?i)^(.*?)[ ._-]*S(\\d{1,2})[ ._-]*E(\\d{1,3})(.*)$")
        private val noise = Regex("(?i)[ ._(\\[-]+(2160p|1080p|720p|480p|4k|uhd|hdr10?|dv|web[ .-]?dl|web[ .-]?rip|blu[ .-]?ray|brrip|bdrip|dvdrip|hdtv|x26[45]|h\\.?26[45]|hevc|avc|aac|ac3|dts|remux|proper|repack)\\b.*$")
        /** "The.Film.2024.1080p.WEB-DL.mkv" becomes "The Film 2024". Camera names such as VID_2024 stay as they are. */
        fun tidy(file: String): String {
            val base = file.replace(Regex("\\.[A-Za-z0-9]{2,5}$"), "")
            if (Regex("^(VID|IMG|MOV|PXL|DSC)[_-]?\\d.*", RegexOption.IGNORE_CASE).matches(base)) return base
            fun clean(s: String) = s.replace(noise, "").replace(Regex("[._]+"), " ").replace(Regex("\\s+"), " ").trim(' ', '-')
            episode.find(base)?.let { m ->
                val (show, s, e, rest) = m.destructured
                return listOf(clean(show), "Season ${s.toInt()}, episode ${e.toInt()}", clean(" $rest")).filter { it.isNotBlank() }.joinToString(", ")
            }
            return clean(base).ifBlank { file }
        }
    }
}

class Frames(private val r: MediaMetadataRetriever) : AutoCloseable {
    val duration = (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0) / 1000.0
    @Synchronized fun at(t: Double, w: Int, h: Int): Bitmap? = r.getScaledFrameAtTime((t * 1e6).toLong(), MediaMetadataRetriever.OPTION_CLOSEST_SYNC, w, h)
    /** The film's own colours, from its first minute to its last. */
    suspend fun colours(count: Int, each: (Int, Int) -> Unit) {
        for (i in 0 until count) {
            coroutineContext.ensureActive()
            val b = runCatching { at(duration * (i + 0.5) / count, 32, 18) }.getOrNull() ?: continue
            val px = IntArray(b.width * b.height); b.getPixels(px, 0, b.width, 0, 0, b.width, b.height)
            // Colourful pixels count for more, so that a dark film still shows its colours.
            var red = 0.0; var green = 0.0; var blue = 0.0; var sum = 0.0
            for (p in px) { val x = p shr 16 and 255; val y = p shr 8 and 255; val z = p and 255; val w = 1.0 + (maxOf(x, y, z) - minOf(x, y, z)) / 24.0; red += x * w; green += y * w; blue += z * w; sum += w }
            val top = maxOf(red, green, blue) / sum; val lift = if (top < 90) 90 / maxOf(top, 12.0) else 1.0
            fun c(v: Double) = (v / sum * lift).toInt().coerceIn(0, 255)
            each(i, (255 shl 24) or (c(red) shl 16) or (c(green) shl 8) or c(blue))
        }
    }
    @Synchronized override fun close() = r.release()
}

/** Where the person stopped in each film, newest first. */
class History(context: Context) {
    data class Entry(val key: String, val media: Media, val time: Double, val duration: Double, val at: Long) { val done get() = duration > 0 && time > duration * 0.95 }
    private val file = File(context.filesDir, "history.json")
    val list = MutableStateFlow(read())

    private fun read(): List<Entry> = runCatching {
        val a = JSONArray(file.readText())
        List(a.length()) { a.getJSONObject(it) }.map { Entry(it.getString("key"), Media(it.getString("uri"), it.getString("title"), duration = it.optDouble("duration", 0.0), page = it.optString("page").ifEmpty { null }), it.getDouble("time"), it.optDouble("duration", 0.0), it.getLong("at")) }
    }.getOrDefault(emptyList())

    fun find(m: Media) = list.value.find { it.key == m.key }
    fun keep(m: Media, time: Double, duration: Double) { if (m.live) return; save(listOf(Entry(m.key, m, time, duration, System.currentTimeMillis())) + list.value.filter { it.key != m.key }) }
    fun remove(key: String) = save(list.value.filter { it.key != key })
    fun clear() = save(emptyList())
    private fun save(new: List<Entry>) {
        list.value = new.take(200)
        val a = JSONArray(); for (e in list.value) a.put(JSONObject().put("key", e.key).put("uri", e.media.uri).put("title", e.media.title).put("page", e.media.page ?: "").put("time", e.time).put("duration", e.duration).put("at", e.at))
        runCatching { val tmp = File(file.path + ".tmp"); tmp.writeText(a.toString()); tmp.renameTo(file) }
    }
}
