package io.shadowshady.lumamusic

import android.app.*
import android.content.Intent
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.IBinder

/** Shares the existing player with Android without starting a second audio engine. */
class PlaybackService : Service() {
    companion object {
        private const val CHANNEL = "luma.playback"
        private const val ID = 72
        internal var control: ((String) -> Unit)? = null
        internal var active: PlaybackService? = null
        internal var playing = false
        internal var shake = false
        internal var headphones = false
        internal var reverseKeys = false
        internal var battery = false
        internal var material = false
        internal var line = ""
        internal var title = ""
        internal var artist = ""
    }

    internal lateinit var companions: CompanionControls
    private lateinit var session: MediaSession
    internal fun token(): MediaSession.Token = session.sessionToken
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onCreate() {
        super.onCreate()
        companions = CompanionControls(this)
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Music playback", NotificationManager.IMPORTANCE_LOW))
        session = MediaSession(this, "Luma Music")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() { control?.invoke("play") }
            override fun onPlayFromMediaId(mediaId: String?, extras: android.os.Bundle?) { if (mediaId == "current") control?.invoke("play") }
            override fun onPause() { control?.invoke("pause") }
            override fun onSkipToNext() { control?.invoke(if (reverseKeys) "prev" else "next") }
            override fun onSkipToPrevious() { control?.invoke(if (reverseKeys) "next" else "prev") }
            override fun onStop() { control?.invoke("pause") }
        })
        session.isActive = true
        active = this
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        refresh()
        if (control == null) stopSelf()
        else intent?.action?.let { control?.invoke(it) }
        return START_NOT_STICKY
    }
    private fun button(op: String, icon: Int, label: String): Notification.Action {
        val pending = PendingIntent.getService(this, 0,
            Intent(this, PlaybackService::class.java).setAction(op), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Action.Builder(icon, label, pending).build()
    }
    internal fun refresh() {
        val subtitle = line.ifBlank { artist }
        val state = if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        session.setPlaybackState(PlaybackState.Builder().setActions(
            PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_SKIP_TO_NEXT)
            .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, if (playing) 1f else 0f).build())
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle).build())
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val note = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title.ifBlank { "Luma Music" }).setContentText(subtitle)
            .setColor(if (material && android.os.Build.VERSION.SDK_INT >= 31) getColor(android.R.color.system_accent1_300) else 0xFFFF829D.toInt())
            .setContentIntent(open).setOnlyAlertOnce(true).setOngoing(playing)
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken)
                .setShowActionsInCompactView(0, 1, 2))
            .addAction(button("prev", android.R.drawable.ic_media_previous, "Previous"))
            .addAction(if (playing) button("pause", android.R.drawable.ic_media_pause, "Pause")
                else button("play", android.R.drawable.ic_media_play, "Play"))
            .addAction(button("next", android.R.drawable.ic_media_next, "Next")).build()
        startForeground(ID, note)
        LumaWidget.update(this)
    }
    override fun onDestroy() {
        active = null
        companions.close()
        session.release()
        title = ""; line = ""; playing = false
        LumaWidget.update(this)
        super.onDestroy()
    }
}
