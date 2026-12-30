package io.github.bhuyainriaoss.vespereel

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import io.github.bhuyainriaoss.vespereel.library.History
import io.github.bhuyainriaoss.vespereel.library.Library
import io.github.bhuyainriaoss.vespereel.play.Player
import io.github.bhuyainriaoss.vespereel.speech.LiveSubtitles
import io.github.bhuyainriaoss.vespereel.speech.Models
import io.github.bhuyainriaoss.vespereel.web.WebVideo
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow

/** Everything that lives as long as the app does. */
class App : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val settings by lazy { Settings(getSharedPreferences("settings", MODE_PRIVATE)) }
    val history by lazy { History(this) }
    val library by lazy { Library(this) }
    val models by lazy { Models(this) }
    val web by lazy { WebVideo(this) }
    val player by lazy { Player(this) }
    val live by lazy { LiveSubtitles(this) }

    /** Short messages for the person, shown at the bottom of whichever screen is open. */
    val message = MutableStateFlow<String?>(null)
}

val Context.app get() = applicationContext as App

class Settings(private val p: SharedPreferences) {
    /** A setting that the screens can watch. */
    inner class Value<T>(private val key: String, private val default: T, private val get: SharedPreferences.() -> T, private val put: SharedPreferences.Editor.(T) -> Unit) {
        val flow = MutableStateFlow(if (p.contains(key)) p.get() else default)
        var now: T
            get() = flow.value
            set(v) { flow.value = v; p.edit().apply { put(v) }.apply() }
    }
    private fun flag(k: String, d: Boolean) = Value(k, d, { getBoolean(k, d) }, { putBoolean(k, it) })
    private fun number(k: String, d: Int) = Value(k, d, { getInt(k, d) }, { putInt(k, it) })
    private fun text(k: String, d: String) = Value(k, d, { getString(k, d) ?: d }, { putString(k, it) })

    val skip = number("skip", 10)
    val background = flag("background", false)
    val pip = flag("pip", true)
    val gestures = flag("gestures", true)
    val colours = flag("colours", true)
    val subtitleSize = number("subtitleSize", 100)
    val webHeight = number("webHeight", 1080)
    val accuracy = text("accuracy", "base")
    val spoken = text("spoken", "auto")
    val show = text("show", "")
    val both = flag("both", false)
    val sort = text("sort", "date")
}
