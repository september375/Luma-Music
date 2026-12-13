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

    suspend fun resolve(id: String, preferAac: Boolean = false): AudioSource {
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
        api.close()
        http.close()
    }
}

internal class AudioSource(
    val url: String, val headers: Map<String,String>, val size: Long?, val chunk: Long, val mime: String?
)
