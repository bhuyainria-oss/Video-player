package io.github.bhuyainriaoss.vespereel.play

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import io.github.bhuyainriaoss.vespereel.MainActivity
import io.github.bhuyainriaoss.vespereel.R
import io.github.bhuyainriaoss.vespereel.app
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/** Keeps the sound going with the screen off, and answers headset buttons and the lock screen. */
class PlaybackService : Service() {
    private lateinit var session: MediaSession
    private var watch: Job? = null
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate(); val player = app.player
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("play", "Playing", NotificationManager.IMPORTANCE_LOW))
        session = MediaSession(this, "Vespereel").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = player.play(); override fun onPause() = player.pause(); override fun onStop() { player.pause(); stopSelf() }
                override fun onSkipToNext() { player.next() }; override fun onSkipToPrevious() { player.previous() }; override fun onSeekTo(pos: Long) = player.seek(pos / 1000.0)
                override fun onFastForward() = player.jump(app.settings.skip.now.toDouble()); override fun onRewind() = player.jump(-app.settings.skip.now.toDouble())
            }); isActive = true
        }
        start(notification())
        watch = app.scope.launch { player.state.map { listOf(it.media?.key, it.playing, it.speed, (it.duration * 10).toInt(), it.seeking) }.distinctUntilChanged().collect { if (player.state.value.media == null) stopSelf() else tell() } }
    }
    private fun start(n: Notification) = ServiceCompat.startForeground(this, 1, n, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
    private fun tell() {
        val s = app.player.state.value; val m = s.media ?: return
        session.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, m.title).putString(MediaMetadata.METADATA_KEY_ARTIST, m.by).putLong(MediaMetadata.METADATA_KEY_DURATION, (s.duration * 1000).toLong()).build())
        session.setPlaybackState(PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_STOP or (if (app.player.has(1)) PlaybackState.ACTION_SKIP_TO_NEXT else 0) or (if (app.player.has(-1)) PlaybackState.ACTION_SKIP_TO_PREVIOUS else 0))
            .setState(if (s.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, (s.time * 1000).toLong(), s.speed.toFloat()).build())
        getSystemService(NotificationManager::class.java).notify(1, notification())
    }
    private fun notification(): Notification {
        val s = app.player.state.value; val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "play").setSmallIcon(R.drawable.ic_play).setContentTitle(s.media?.title ?: "Vespereel").setContentText(s.media?.by).setContentIntent(open).setOngoing(s.playing)
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken)).build()
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_NOT_STICKY
    override fun onTaskRemoved(rootIntent: Intent?) { app.player.pause(); stopSelf() }
    override fun onDestroy() { watch?.cancel(); session.release(); super.onDestroy() }
}
