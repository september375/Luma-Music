package io.shadowshady.lumamusic

import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.cipher.YouTubeCipherService
import com.metrolist.innertubex.extraction.AudioQuality
import com.metrolist.innertubex.extraction.ContentHints
import com.metrolist.innertubex.extraction.InnerTubeExtractor
import com.metrolist.innertubex.extraction.YtConfigParserImpl
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import java.net.URI
import kotlinx.coroutines.*

/** Guest audio only. Never pass account cookies or playlist credentials to this client. */
internal class MusicResolver : AutoCloseable {
    private val http = HttpClient(OkHttp) {
        install(ContentNegotiation) {
            json(Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true })
        }
        install(HttpTimeout) {
            connectTimeoutMillis = 10000
            requestTimeoutMillis = 18000
            socketTimeoutMillis = 15000
        }
    }
    private val api = InnerTube(http)
    private val extractor = InnerTubeExtractor(
        configParser = YtConfigParserImpl(http, api),
        cipherService = YouTubeCipherService(http),
        innerTube = api
    )

    private val prepared = PreparedTrack { extract(it, false) }

    fun prime(id: String) = prepared.prime(id)

    suspend fun resolve(id: String, preferAac: Boolean = false): AudioSource {
        if (!preferAac) prepared.take(id)?.let { return it }
        return extract(id, preferAac)
    }

    private suspend fun extract(id: String, preferAac: Boolean): AudioSource {
        require(Regex("[a-zA-Z0-9_-]{11}").matches(id))
        val result = extractor.extract(
            videoId = id,
            hints = ContentHints(wantVideo = false).withStreamCapabilities(
                allowHls = false, allowSabr = false, allowBoundedRange = true
            ),
            audioQuality = if (preferAac) AudioQuality.MP4 else AudioQuality.AUTO
        ) ?: error("No playable audio")
        val uri = URI(result.audioUrl)
        require(uri.scheme == "https" && uri.host?.endsWith(".googlevideo.com") == true &&
            uri.userInfo == null && uri.port in listOf(-1, 443))
        val type = result.mimeType?.substringBefore(';')
        require(type == null || type.startsWith("audio/"))
        val headers = result.headers.filterKeys {
            it.lowercase() !in setOf("cookie", "authorization", "proxy-authorization", "host", "range", "content-length")
        }
        return AudioSource(result.audioUrl, headers, result.contentLengthBytes?.takeIf { it > 0 },
            result.rangeChunkSizeBytes.takeIf { it > 0 }?.coerceAtMost(1048576L) ?: 1048576L, type)
    }

    override fun close() {
        prepared.close()
        api.close()
        http.close()
    }
}

internal class AudioSource(
    val url: String, val headers: Map<String,String>, val size: Long?, val chunk: Long, val mime: String?
)

// A tap can claim the same in-flight lookup. Never keep audio bytes here.
internal class PreparedTrack(private val lookup: suspend (String) -> AudioSource) : AutoCloseable {
    private val background = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var work: Deferred<AudioSource?>? = null
    private var key = ""
    private var started = 0L

    @Synchronized
    fun prime(id: String) {
        if (!id.matches(Regex("[a-zA-Z0-9_-]{11}"))) return
        val now = System.nanoTime()
        if (key == id && work != null && now - started < 30000000000L) return
        work?.cancel()
        key = id
        started = now
        work = background.async {
            try {
                withTimeoutOrNull(12000L) { lookup(id) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
        }
    }

    private fun claim(id: String): Deferred<AudioSource?>? = synchronized(this) {
        val pending = work
        work = null
        if (key == id && System.nanoTime() - started < 30000000000L) pending
        else { pending?.cancel(); null }
    }

    suspend fun take(id: String): AudioSource? {
        val pending = claim(id) ?: return null
        return try { pending.await() } finally { pending.cancel() }
    }

    override fun close() { background.cancel() }
}
