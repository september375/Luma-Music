package io.shadowshady.lumamusic

import android.app.PendingIntent
import android.appwidget.*
import android.content.*
import android.hardware.*
import android.media.*
import android.os.SystemClock
import android.widget.RemoteViews

class LumaWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) = update(c)
    companion object {
        fun update(c: Context) {
            val views = RemoteViews(c.packageName, R.layout.luma_widget)
            val open = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            views.setTextViewText(R.id.luma_title, PlaybackService.title.ifBlank { "Open Luma Music" })
            views.setOnClickPendingIntent(R.id.luma_title, open)
            views.setTextViewText(R.id.luma_toggle, if (PlaybackService.playing) "Pause" else "Play")
            for ((id, action) in listOf(R.id.luma_prev to "prev", R.id.luma_toggle to (if (PlaybackService.playing) "pause" else "play"), R.id.luma_next to "next")) {
                val command = PendingIntent.getService(c, id, Intent(c, PlaybackService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE)
                views.setOnClickPendingIntent(id, if (PlaybackService.control == null) open else command)
            }
            AppWidgetManager.getInstance(c).updateAppWidget(ComponentName(c, LumaWidget::class.java), views)
        }
    }
}

internal class CompanionControls(c: Context) : SensorEventListener {
    private val sensors = c.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val audio = c.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var last = 0L
    private var ready = false
    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
            if (ready && PlaybackService.headphones && !PlaybackService.playing && added.any { it.isSink && it.type in listOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_USB_HEADSET) })
                PlaybackService.control?.invoke("play")
            ready = true
        }
    }
    init { audio.registerAudioDeviceCallback(devices, null); configure() }
    fun configure() {
        sensors.unregisterListener(this)
        if (PlaybackService.shake && !PlaybackService.battery)
            sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
    }
    override fun onSensorChanged(e: SensorEvent) {
        val now = SystemClock.elapsedRealtime()
        if (now-last > 2500 && e.values.take(3).sumOf { (it*it).toDouble() } > 625) {
            last = now
            PlaybackService.control?.invoke("shake")
        }
    }
    override fun onAccuracyChanged(s: Sensor?, accuracy: Int) {}
    fun close() { sensors.unregisterListener(this); audio.unregisterAudioDeviceCallback(devices) }
}

// Android Auto can browse the active phone session. Do not expose private local files.
class LumaCarBrowser : android.service.media.MediaBrowserService() {
    override fun onGetRoot(clientPackageName: String, clientUid: Int, rootHints: android.os.Bundle?): BrowserRoot? {
        if (clientPackageName != "com.google.android.projection.gearhead" ||
            packageManager.getPackagesForUid(clientUid)?.contains(clientPackageName) != true) return null
        val player = PlaybackService.active ?: return null
        if (sessionToken == null) setSessionToken(player.token())
        return BrowserRoot("playing", null)
    }
    override fun onLoadChildren(parentId: String, result: Result<MutableList<android.media.browse.MediaBrowser.MediaItem>>) {
        val children = mutableListOf<android.media.browse.MediaBrowser.MediaItem>()
        if (parentId == "playing" && PlaybackService.active != null) {
            val item = MediaDescription.Builder().setMediaId("current")
                .setTitle(PlaybackService.title).setSubtitle(PlaybackService.artist).build()
            children.add(android.media.browse.MediaBrowser.MediaItem(item, android.media.browse.MediaBrowser.MediaItem.FLAG_PLAYABLE))
        }
        result.sendResult(children)
    }
}
