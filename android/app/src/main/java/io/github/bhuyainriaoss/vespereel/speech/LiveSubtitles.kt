package io.github.bhuyainriaoss.vespereel.speech

import io.github.bhuyainriaoss.vespereel.App
import io.github.bhuyainriaoss.vespereel.text.Cue
import io.github.bhuyainriaoss.vespereel.text.Languages
import io.github.bhuyainriaoss.vespereel.text.Sentences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import java.util.concurrent.Executors

/** Subtitles Vespereel makes itself: written from the sound, or translated from the ones a film has. */
class LiveSubtitles(private val app: App) {
    enum class Source { SOUND, TRACK }
    data class State(
        val source: Source? = null, val from: String? = null, val to: String? = null, val both: Boolean = false,
        val spoken: List<Cue> = emptyList(), val shown: List<Cue> = emptyList(), val upTo: Double = 0.0, val working: Boolean = false, val waiting: Int = 0,
        /** The language that was recognised, when the person let Vespereel find out by itself. */
        val language: String? = null,
        /** A better listening model exists for this language but is not downloaded. */
        val offer: Boolean = false,
    ) {
        val on get() = source != null
        /** The lines to read along with: the translation if there is one. */
        val lines get() = if (to != null) shown else spoken
        val done get() = !working && waiting == 0
    }
    val state = MutableStateFlow(State())
    private val thread = Executors.newSingleThreadExecutor { Thread(it, "translator").apply { priority = Thread.NORM_PRIORITY - 1 } }.asCoroutineDispatcher()
    private var translator: Translator? = null
    private var listener: Listener? = null
    @Volatile private var round = 0
    private var start = 0.0
    private val queue = ArrayList<Cue>()
    private var busy = false

    /** Which downloads are needed to write what is spoken and show it in [to] (null: as spoken). */
    fun needs(sound: Boolean, from: String?, to: String?) = listOfNotNull(Models.listener(from, app.settings.accuracy.now).takeIf { sound }, Models.TRANSLATE.takeIf { to != null && to != from })

    // From the sound --------------------------------------------------------
    fun fromSound(spoken: String?, to: String?, both: Boolean) {
        stop(); state.value = State(Source.SOUND, spoken, to?.takeIf { it != spoken }, both, working = true); app.player.subtitlesVisible(false); app.player.onSeek = ::moved
        listen((app.player.state.value.time - 1).coerceAtLeast(0.0))
    }
    /** Every start and every jump begins a new round; what an older round still delivers is ignored. */
    private fun listen(at: Double) {
        val media = app.player.state.value.media ?: return; val s = state.value; val mine = ++round; listener?.stop(); start = at
        synchronized(queue) { queue.clear() }; state.update { it.copy(upTo = at, working = true, waiting = 0) }
        val language = s.from ?: s.language; val best = Models.listener(language, app.settings.accuracy.now); val model = if (app.models.ready(best)) best else app.settings.accuracy.now
        listener = Listener(app, media, if (media.sound == null) app.player.state.value.selected("audio")?.id else null, at, model, language, now = { app.player.state.value.time }, hold = { synchronized(queue) { queue.size > 8 } },
            renew = { media.page?.let { runBlocking { app.web.resolve(it) } } },
            onCue = { cue, more -> if (mine == round) {
                state.update { it.copy(spoken = merge(it.spoken, cue), upTo = maxOf(it.upTo, cue.end)) }
                if (s.to != null) { synchronized(queue) { queue += cue }; if (!more) app.scope.launch { flush(mine) } }
            } },
            onLanguage = { code -> if (mine == round) app.scope.launch { settled(code) } },
            onProgress = { t -> if (mine == round) state.update { it.copy(upTo = t) } },
            onEnd = { e -> if (mine == round) app.scope.launch { state.update { it.copy(working = false) }; if (e != null) { app.message.value = "Making subtitles stopped. ${e.message ?: ""}".trim(); if (state.value.lines.isEmpty()) stop() } } },
        ).also { it.start() }
    }
    /** After a jump, listening goes on from the new place unless that part was already heard. */
    private fun moved(t: Double) { val s = state.value; if (s.source == Source.SOUND && (t < start - 1 || t > s.upTo + 20)) listen((t - 1).coerceAtLeast(0.0)) }
    private fun settled(code: String) {
        val better = code in Languages.east && Models.listener(code, app.settings.accuracy.now) == Models.EAST
        state.update { it.copy(language = code, offer = better && !app.models.ready(Models.EAST)) }
        if (better && app.models.ready(Models.EAST)) switch()
    }
    private fun switch() { val t = app.player.state.value.time; listen(((state.value.spoken.find { t >= it.start && t < it.end }?.start ?: t) - .5).coerceAtLeast(0.0)) }
    /** Downloads the model made for this language and goes on with it. */
    fun improve() = app.scope.launch { state.update { it.copy(offer = false) }; runCatching { app.models.get(listOf(Models.EAST)) }.onSuccess { if (state.value.source == Source.SOUND) switch() }.onFailure { app.message.value = it.message ?: "The download did not finish." } }

    /**
     * Translation takes longer than listening, so what is about to be spoken comes first, a few lines at a time.
     * Lines that were missed are filled in when there is time.
     */
    private suspend fun flush(mine: Int) {
        if (busy || synchronized(queue) { queue.isEmpty() }) return; busy = true
        try { while (mine == round) {
            val now = app.player.state.value.time
            val part = synchronized(queue) {
                queue.sortBy { it.start }; if (queue.isEmpty()) return@synchronized emptyList()
                val at = queue.indexOfFirst { it.end > now + .3 }.coerceAtLeast(0); val most = if (queue[at].start < now + 12) 3 else 6; val out = mutableListOf(queue.removeAt(at))
                // Never half a sentence.
                while (at < queue.size && out.size < 8 && (out.size < most || !Sentences.ends(out.last().text)) && queue[at].start - out.last().end < (if (out.size < most) 60.0 else .4)) out += queue.removeAt(at)
                out
            }
            state.update { it.copy(waiting = synchronized(queue) { queue.size } + part.size) }; if (part.isEmpty()) break
            if (!translate(part, state.value.from ?: state.value.language ?: part.firstNotNullOfOrNull { it.lang } ?: "en", state.value.to ?: break, mine)) break
        } } finally { busy = false }
        if (mine != round) flush(round) // lines of a newer round were waiting for this one
    }
    private suspend fun translate(cues: List<Cue>, from: String, to: String, mine: Int): Boolean {
        val new = runCatching { withContext(thread) { if (mine != round) return@withContext emptyList(); val t = translator ?: Translator(app.models.folder(Models.TRANSLATE)).also { translator = it }; t.lines(cues.map { it.text }, from, to) } }
            .getOrElse { if (mine == round) { app.message.value = "Translating stopped. Your phone may not have enough free memory."; stop() }; return false }
        // A line may have ended while it was being translated.
        if (mine == round) state.update { s -> new.foldIndexed(s) { i, a, x -> if (x.isBlank()) a else a.copy(shown = merge(a.shown, cues[i].copy(text = x, lang = to, end = s.spoken.find { it.start == cues[i].start }?.end ?: cues[i].end))) } }
        return mine == round
    }

    // From the film's own subtitles -----------------------------------------
    /**
     * mpv is asked for each line a few seconds early, while hiding them itself, so the translation is ready when
     * the line is spoken. This works for every kind of text subtitle.
     */
    fun fromTrack(id: Int, from: String, to: String, both: Boolean) {
        stop(); val mine = ++round; val p = app.player
        state.value = State(Source.TRACK, from, to, both, working = true); p.select("sub", id); p.subtitlesVisible(false); p.subtitleDelay(-EARLY)
        var text = ""; var since = 0.0; p.onSeek = { text = "" }
        app.scope.launch(Dispatchers.IO) { while (mine == round) {
            delay(120); val (at, raw) = p.readSubtitle() ?: continue; if (raw.trim() == text || mine != round) continue
            val now = at + EARLY; val old = text; text = raw.trim()
            if (old.isNotEmpty() && now > since) state.update { it.copy(spoken = it.spoken.map { x -> if (x.start == since) x.copy(end = now) else x }, shown = it.shown.map { x -> if (x.start == since) x.copy(end = now) else x }) }
            if (text.isNotEmpty()) {
                since = now; val open = Cue(since, since + 8, text, from) // the end is corrected when the line goes away
                if (state.value.shown.none { Math.abs(it.start - since) < .3 }) { state.update { it.copy(spoken = merge(it.spoken, open)) }; synchronized(queue) { queue += open }; app.scope.launch { flush(mine) } }
            }
        } }
    }

    /** After a jump back the same words are heard again; the new line takes the place of the old ones. */
    private fun merge(list: List<Cue>, new: Cue): List<Cue> {
        val l = (list.filter { x -> val both = minOf(x.end, new.end) - maxOf(x.start, new.start); both < .1 || (Math.abs(x.start - new.start) > .1 && both < (x.end - x.start) / 2) } + new).sortedBy { it.start }
        return l.mapIndexed { i, c -> val n = l.getOrNull(i + 1); if (n != null && c.end > n.start) c.copy(end = n.start) else c }
    }
    fun stop() {
        round++; listener?.stop(); listener = null; synchronized(queue) { queue.clear() }; val p = app.player; p.onSeek = null
        if (state.value.source != null) { p.subtitleDelay(0.0); p.subtitlesVisible(true) }
        state.value = State()
    }
    /** Lets go of about 900 MB when no film is open. */
    fun rest() { stop(); app.scope.launch(thread) { translator?.close(); translator = null } }
    fun languages() = Languages.translator.keys.sortedBy { Languages.name(it) }
    private companion object { const val EARLY = 5.0 }
}
