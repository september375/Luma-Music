package io.shadowshady.lumamusic

import android.content.Context
import android.webkit.WebView
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import org.json.JSONObject
import java.io.EOFException
import java.util.concurrent.TimeUnit

// ExoPlayer can seek anywhere in the logical file. Each upstream read covers
// a bounded part of that file with the headers selected by the resolver.
@UnstableApi
internal class AudioRanges(private val upstream: DataSource, private val audio: AudioSource) :
    DataSource by upstream {
    private lateinit var original: DataSpec
    private var cursor = 0L
    private var limit = 0L
    private var next = 0L
    private var opened = false

    override fun open(dataSpec: DataSpec): Long {
        val size = audio.size ?: return upstream.open(dataSpec)
        original = dataSpec
        cursor = dataSpec.position
        if (cursor > size) throw EOFException("Seek outside track")
        limit = if (dataSpec.length == C.LENGTH_UNSET.toLong()) size
            else cursor + minOf(size - cursor, dataSpec.length)
        next = cursor
        if (cursor < limit) advance()
        return limit - cursor
    }

    private fun advance() {
        close()
        next = minOf(limit, cursor + audio.chunk)
        opened = true
        upstream.open(original.buildUpon().setPosition(cursor).setLength(next - cursor).build())
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (audio.size == null) return upstream.read(buffer, offset, length)
        if (length == 0) return 0
        if (cursor == limit) return C.RESULT_END_OF_INPUT
        if (cursor == next) advance()
        val count = upstream.read(buffer, offset, minOf(next - cursor, length.toLong()).toInt())
        if (count < 0) throw EOFException("Audio range ended early")
        cursor += count
        return count
    }

    override fun close() {
        if (opened || audio.size == null) upstream.close()
        opened = false
    }
}

@UnstableApi
internal class AndroidMusic(private val context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val lazyResolver = lazy { MusicResolver() }
    private val client by lazy {
        OkHttpClient.Builder().connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(18, TimeUnit.SECONDS).followSslRedirects(false)
            .addNetworkInterceptor { chain ->
                val url = chain.request().url
                if (!url.isHttps || !url.host.endsWith(".googlevideo.com") || url.port != 443)
                    throw java.io.IOException("Unsupported media server")
                chain.proceed(chain.request())
            }.build()
    }
    private var work: Job? = null
    private var player: ExoPlayer? = null
    private var request = ""
    private var reply: JavaScriptReplyProxy? = null
    private var gain = 1f
    private var position = 0L
    private var wantsPlay = true
    private var timer: Job? = null
    private var stopLater: Job? = null
    // MainActivity constructs this bridge before Android attaches its base
    // context. An explicit Intent looks up the package name, so defer it.
    private val service by lazy {
        android.content.Intent(context, PlaybackService::class.java)
    }
    private fun command(op: String) {
        when (op) {
            "play" -> { wantsPlay = true; player?.play() }
            "pause" -> { wantsPlay = false; player?.pause() }
            "prev", "next", "shake" -> send(op)
        }
    }

    fun attach(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(view, "LumaAudio",
            setOf("https://tauri.localhost", "http://tauri.localhost")) { _, msg, _, main, proxy ->
            if (!main) return@addWebMessageListener
            val args = runCatching { JSONObject(msg.data ?: "") }.getOrNull() ?: return@addWebMessageListener
            val key = args.optString("request")
            if (!key.matches(Regex("[0-9]{1,18}"))) return@addWebMessageListener
            val pos = (args.optDouble("time", 0.0) * 1000).toLong().coerceIn(0L, 86400000L)
            val volume = args.optDouble("volume", 1.0).toFloat().coerceIn(0f, 1f)
            if (key == "0" && args.optString("op") == "options") {
                PlaybackService.shake = args.optBoolean("shake")
                PlaybackService.headphones = args.optBoolean("headphones")
                PlaybackService.reverseKeys = args.optBoolean("reverseKeys")
                PlaybackService.battery = args.optBoolean("battery")
                PlaybackService.material = args.optBoolean("material")
                if (!args.optBoolean("lockLyrics")) PlaybackService.line = ""
                PlaybackService.active?.companions?.configure()
                PlaybackService.active?.refresh()
            } else if (key == "0" && args.optString("op") == "line") {
                PlaybackService.line = args.optString("line").take(200)
                PlaybackService.active?.refresh()
            } else if (key == "0" && args.optString("op") == "releases") {
                context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,
                    android.net.Uri.parse("https://github.com/september375/Luma-Music/releases/latest")))
            } else if (key == "0" && args.optString("op") == "prime") {
                lazyResolver.value.prime(args.optString("id"))
            } else if (args.optString("op") == "load") {
                val id = args.optString("id")
                if (!id.matches(Regex("[A-Za-z0-9_-]{11}"))) return@addWebMessageListener
                reset()
                reply = proxy
                request = key
                gain = volume
                position = pos
                wantsPlay = true
                PlaybackService.line = ""
                PlaybackService.title = args.optString("title").take(200)
                PlaybackService.artist = args.optString("artist").take(200)
                PlaybackService.control = ::command
                stopLater?.cancel()
                if (PlaybackService.active == null) runCatching { context.startForegroundService(service) }
                else PlaybackService.active?.refresh()
                start(id, false)
            } else if (key == request) {
                when (args.optString("op")) {
                    "play" -> { wantsPlay = true; player?.play() }
                    "pause" -> { wantsPlay = false; player?.pause() }
                    "seek" -> { position = pos; player?.seekTo(pos) }
                    "volume" -> { gain = volume; player?.volume = gain }
                    "prime" -> if (player?.isPlaying == true) lazyResolver.value.prime(args.optString("id"))
                    "sleep" -> {
                        timer?.cancel()
                        val until = args.optLong("until")
                        if (until > 0L) timer = scope.launch {
                            delay((until - System.currentTimeMillis()).coerceIn(0L, 86400000L))
                            command("pause")
                        }
                    }
                    "release" -> reset()
                }
            }
        }
    }

    private fun send(event: String, detail: String = "") {
        if (event == "playing" || event == "paused" || event == "ended" || event == "error") {
            PlaybackService.playing = event == "playing"
            PlaybackService.active?.refresh()
            if (event == "error") context.stopService(service)
        }
        val p = player
        val data = JSONObject().put("request", request).put("event", event)
            .put("time", (p?.currentPosition ?: position).coerceAtLeast(0L) / 1000.0)
            .put("duration", (p?.duration ?: 0L).coerceAtLeast(0L) / 1000.0)
            .put("detail", detail)
        runCatching { reply?.postMessage(data.toString()) }
    }

    private fun start(id: String, aac: Boolean) {
        work?.cancel()
        val previous = player
        player = null
        previous?.release()
        work = scope.launch {
            try {
                val audio = withTimeoutOrNull(45000L) {
                    withContext(Dispatchers.IO) { lazyResolver.value.resolve(id, aac) }
                } ?: error("Audio lookup timed out")
                ensureActive()
                val http = OkHttpDataSource.Factory(client).setDefaultRequestProperties(audio.headers)
                val factory = DataSource.Factory { AudioRanges(http.createDataSource(), audio) }
                val item = MediaItem.Builder().setUri(audio.url).setMimeType(audio.mime).build()
                // Keep enough audio for short Wi-Fi dropouts without buffering most of a short song.
                val buffer = DefaultLoadControl.Builder()
                    .setBufferDurationsMsForStreaming(8000, 18000, 500, 2000)
                    .setTargetBufferBytes(1024 * 1024)
                    .build()
                val p = ExoPlayer.Builder(context).setLoadControl(buffer).build()
                player = p
                p.setAudioAttributes(AudioAttributes.DEFAULT, true)
                p.setHandleAudioBecomingNoisy(true)
                p.setWakeMode(C.WAKE_MODE_NETWORK)
                p.volume = gain
                p.addListener(object : Player.Listener {
                    override fun onIsPlayingChanged(isPlaying: Boolean) {
                        if (player === p && isPlaying) send("playing")
                    }
                    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                        if (player === p && !playWhenReady) send("paused")
                    }
                    override fun onPlaybackStateChanged(state: Int) {
                        if (player === p && state == Player.STATE_ENDED) send("ended")
                    }
                    override fun onPlayerError(error: PlaybackException) {
                        if (player !== p) return
                        val code = generateSequence<Throwable>(error) { it.cause }
                            .filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode
                        if (code == null && !aac && error.errorCode in 4001..4999) {
                            position = p.currentPosition.coerceAtLeast(0L)
                            scope.launch { yield(); if (player === p) start(id, true) }
                        } else {
                            send("error", if (code != null) "Audio server returned HTTP $code."
                                else "Android playback failed (${error.errorCodeName}).")
                        }
                    }
                })
                p.setMediaSource(ProgressiveMediaSource.Factory(factory).createMediaSource(item), position)
                p.prepare()
                p.playWhenReady = wantsPlay
                while (isActive && player === p) {
                    delay(500)
                    if (p.isPlaying) send("time")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                send("error", "InnerTubeX could not resolve this song.")
            } catch (_: LinkageError) {
                send("error", "The native audio library is unavailable.")
            }
        }
    }

    private fun reset() {
        timer?.cancel()
        PlaybackService.control = null
        PlaybackService.playing = false
        stopLater?.cancel()
        stopLater = scope.launch {
            delay(1500)
            if (PlaybackService.control == null) context.stopService(service)
        }
        work?.cancel()
        work = null
        reply = null
        request = ""
        val old = player
        player = null
        old?.release()
    }

    fun destroy() {
        reset()
        scope.cancel()
        context.stopService(service)
        if (lazyResolver.isInitialized()) lazyResolver.value.close()
    }
}

