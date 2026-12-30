package io.github.bhuyainriaoss.vespereel.speech

import io.github.bhuyainriaoss.vespereel.App
import io.github.bhuyainriaoss.vespereel.text.Cue
import io.github.bhuyainriaoss.vespereel.text.Languages
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.Executors

/** Subtitles Vespereel makes itself: written from the sound, or translated from the ones a film has. */
class LiveSubtitles(private val app: App) {
    enum class Source { SOUND, TRACK }
    data class State(
        val source: Source? = null, val from: String? = null, val to: String? = null, val both: Boolean = false,
        val spoken: List<Cue> = emptyList(), val shown: List<Cue> = emptyList(), val upTo: Double = 0.0, val working: Boolean = false,
    ) {
        val on get() = source != null
        /** The lines to read along with: the translation if there is one. */
        val lines get() = if (to != null) shown else spoken
    }
    val state = MutableStateFlow(State())
    private val thread = Executors.newSingleThreadExecutor { Thread(it, "translator").apply { priority = Thread.NORM_PRIORITY - 1 } }.asCoroutineDispatcher()
    private var translator: Translator? = null
    private var listener: Listener? = null
    @Volatile private var round = 0

    /** Which downloads are needed to write what is spoken and show it in [to] (null: as spoken). */
    fun needs(sound: Boolean, from: String?, to: String?) = listOfNotNull(app.settings.accuracy.now.takeIf { sound }, Models.TRANSLATE.takeIf { to != null && to != from })

    fun fromSound(spoken: String?, to: String?, both: Boolean) {
        stop(); val target = to?.takeIf { it != spoken }
        state.value = State(Source.SOUND, spoken, target, both, working = true); app.player.subtitlesVisible(false)
        listen((app.player.state.value.time - 1).coerceAtLeast(0.0)); app.player.onSeek = ::moved
    }
    private fun listen(at: Double) {
        val media = app.player.state.value.media ?: return; val s = state.value; val mine = ++round; listener?.stop()
        val track = if (media.sound == null) app.player.state.value.selected("audio")?.id else null
        val queue = mutableListOf<Cue>()
        fun flush() { val part = synchronized(queue) { queue.toList().also { queue.clear() } }; if (part.isNotEmpty()) translate(part, s.to!!, mine) }
        listener = Listener(app, media, track, at, app.settings.accuracy.now, s.from, { app.player.state.value.time }, { cue ->
            if (mine == round) {
                state.update { it.copy(spoken = merge(it.spoken, listOf(cue)), upTo = maxOf(it.upTo, cue.end)) }
                // A sentence is worth waiting for, but not for long.
                if (s.to != null) { val full = synchronized(queue) { queue += cue; queue.size >= 4 || cue.text.trimEnd().takeLast(1).let { it.isNotEmpty() && it in ".!?…。！？।" } }; if (full) flush() }
            }
        }, { t -> if (mine == round) state.update { it.copy(upTo = t) } }, { e -> if (mine == round) { flush(); state.update { it.copy(working = false) }; if (e != null) { app.message.value = "Making subtitles stopped. ${e.message ?: ""}".trim(); stop() } } }).also { it.start() }
        start = at
    }
    private var start = 0.0
    /** After a jump, listening goes on from the new place unless that part was already heard. */
    private fun moved(t: Double) {
        val s = state.value; if (s.source != Source.SOUND || (t >= start - 1 && t <= s.upTo + 20)) return
        state.update { it.copy(upTo = t, working = true) }; listen((t - 1).coerceAtLeast(0.0))
    }

    /**
     * Translates subtitles the film has. mpv is asked for each line a few seconds early, while hiding them itself,
     * so the translation is ready when the line is spoken. This works for every kind of text subtitle.
     */
    fun fromTrack(id: Int, from: String, to: String, both: Boolean) {
        stop(); val mine = ++round; val p = app.player
        state.value = State(Source.TRACK, from, to, both, working = true); p.select("sub", id); p.subtitlesVisible(false); p.subtitleDelay(-EARLY)
        var text = ""; var since = 0.0
        p.onSeek = { text = "" }
        app.scope.launch(Dispatchers.IO) { while (mine == round) {
            delay(120); val (at, raw) = p.readSubtitle() ?: continue; if (raw.trim() == text || mine != round) continue
            val now = at + EARLY; val old = text; text = raw.trim()
            if (mine == round && old.isNotEmpty() && now > since) { val c = Cue(since, now, old, from); state.update { it.copy(spoken = merge(it.spoken, listOf(c)), shown = it.shown.map { x -> if (x.start == since) x.copy(end = now) else x }) } }
            if (mine == round && text.isNotEmpty()) {
                since = now; val open = Cue(since, since + 8, text, from) // the end is corrected when the line goes away
                if (state.value.shown.none { Math.abs(it.start - since) < 0.3 }) { state.update { it.copy(spoken = merge(it.spoken, listOf(open))) }; translate(listOf(open), to, mine) }
            }
        } }
    }

    private fun translate(cues: List<Cue>, to: String, mine: Int) = app.scope.launch {
        runCatching {
            withContext(thread) {
                if (mine != round) return@withContext emptyList()
                val t = translator ?: Translator(app.models.folder(Models.TRANSLATE)).also { translator = it }
                val from = cues.firstNotNullOfOrNull { it.lang } ?: "en"
                t.lines(cues.map { it.text }, from, to).mapIndexedNotNull { i, x -> if (x.isBlank()) null else cues[i].copy(text = x, lang = to) }
            }
        }.onSuccess { new ->
            // A line may have ended while it was being translated.
            if (mine == round && new.isNotEmpty()) state.update { s -> s.copy(shown = merge(s.shown, new.map { n -> s.spoken.find { it.start == n.start }?.let { n.copy(end = it.end) } ?: n })) }
        }.onFailure { if (mine == round) { app.message.value = "Translating stopped. Your phone may not have enough free memory."; stop() } }
    }
    private fun merge(list: List<Cue>, new: List<Cue>): List<Cue> {
        val out = list.filter { a -> new.none { b -> Math.abs(a.start - b.start) < 0.2 } } + new
        return out.sortedBy { it.start }.let { l -> l.mapIndexed { i, c -> val n = l.getOrNull(i + 1); if (n != null && c.end > n.start) c.copy(end = n.start) else c } }
    }
    fun stop() {
        round++; listener?.stop(); listener = null; val p = app.player; p.onSeek = null
        if (state.value.source != null) { p.subtitleDelay(0.0); p.subtitlesVisible(true) }
        state.value = State()
    }
    /** Lets go of about 900 MB when no film is open. */
    fun rest() { stop(); app.scope.launch(thread) { translator?.close(); translator = null } }
    fun languages() = Languages.translator.keys.sortedBy { Languages.name(it) }
    private companion object { const val EARLY = 5.0 }
}
