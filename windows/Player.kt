package io.shadowshady.lumamusic

import com.sun.jna.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.*
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlinx.coroutines.channels.Channel

// libmpv client API and stream_cb.h on x64. The only player input is our
// read-only stream. Signed URLs and request headers never reach the WebView.
interface Mpv : Library {
    fun mpv_create(): Pointer?
    fun mpv_set_option_string(p: Pointer, name: String, value: String): Int
    fun mpv_initialize(p: Pointer): Int
    fun mpv_stream_cb_add_ro(p: Pointer, name: String, cookie: Pointer?, open: Open): Int
    fun mpv_command(p: Pointer, args: StringArray): Int
    fun mpv_set_property_string(p: Pointer, name: String, value: String): Int
    fun mpv_get_property_string(p: Pointer, name: String): Pointer?
    fun mpv_wait_event(p: Pointer, timeout: Double): Pointer
    fun mpv_free(p: Pointer)
    fun mpv_terminate_destroy(p: Pointer)
}
fun interface Open : Callback { fun invoke(ctx: Pointer?, uri: String, fields: Pointer): Int }
fun interface Read : Callback { fun invoke(ctx: Pointer?, buffer: Pointer, length: Long): Long }
fun interface Seek : Callback { fun invoke(ctx: Pointer?, offset: Long): Long }
fun interface Size : Callback { fun invoke(ctx: Pointer?): Long }
fun interface Close : Callback { fun invoke(ctx: Pointer?) }

private val mpv by lazy {
    val lib = if (Platform.isWindows()) File("libmpv-2.dll").canonicalPath else "libmpv.so.2"
    Native.load(lib, Mpv::class.java)
}
private val http = OkHttpClient.Builder().connectTimeout(8,TimeUnit.SECONDS)
    .callTimeout(15,TimeUnit.SECONDS).followSslRedirects(false)
    .addNetworkInterceptor { chain ->
        val url = chain.request().url
        if (!url.isHttps || !url.host.endsWith(".googlevideo.com") || url.port != 443)
            throw IOException("Unexpected media host")
        chain.proceed(chain.request())
    }.build()

internal class MediaReader(val length: Long, val block: Long,
    private val fetch: (Long,Long)->ByteArray) {
    @Volatile var cancelled = false
    @Volatile var failure = ""
    private var pos = 0L
    private var base = -1L
    private var cache = ByteArray(0)
    private fun readBlock(start:Long,end:Long):ByteArray {
        for(attempt in 0..2){
            if(cancelled) throw InterruptedIOException()
            try {
                val block=fetch(start,end-1)
                if(block.size.toLong()!=end-start)throw EOFException()
                return block
            } catch(e:PlaybackError){throw e}
              catch(e:IOException){
                if(attempt==2)throw e
                Thread.sleep(250L shl attempt)
            }
        }
        error("Retries exhausted")
    }
    private val read = Read { _, dest, count ->
        if (cancelled || pos >= length || count <= 0) return@Read 0L
        try {
            if (pos < base || pos >= base + cache.size) {
                // Deliver the first bytes promptly, then amortize request latency on longer reads.
                val span = if (pos == 0L) minOf(block, 65536L) else block
                val end = minOf(length, pos + span)
                val data = readBlock(pos,end)
                cache = data
                base = pos
            }
            val n = minOf(count, base + cache.size - pos).toInt()
            dest.write(0,cache,(pos-base).toInt(),n)
            pos += n
            n.toLong()
        } catch (e: Throwable) {
            if (!cancelled) failure = (e as? PlaybackError)?.message ?: "The audio transfer was interrupted."
            -1L
        }
    }
    private val seek = Seek { _, n -> if (n in 0..length) { pos=n; n } else -1L }
    private val size = Size { length }
    private val close = Close { }
    private val cancel = Close { cancelled=true }
    val open = Open { _, _, fields ->
        fields.setPointer(0,null)
        listOf(read,seek,size,close,cancel).forEachIndexed { i, callback ->
            fields.setPointer((i+1)*8L, CallbackReference.getFunctionPointer(callback))
        }
        0
    }
}

private class PlaybackError(message:String):IOException(message)
private suspend fun online(id:String, resolver: MusicResolver):MediaReader {
    val track=resolver.resolve(id)
    val length=track.size ?: track.url.mediaLength() ?: throw PlaybackError("Missing audio length.")
    require(length>0)
    val block=track.chunk.coerceIn(1,524288)
    return MediaReader(length,block) { start,end ->
        val request=Request.Builder().url(track.url)
        track.headers.forEach { (k,v)->request.header(k,v) }
        request.header("Range","bytes=$start-$end").header("Accept-Encoding","identity")
        http.newCall(request.build()).execute().use { response ->
            if(response.code in 500..599 || response.code==408)throw IOException()
            if (!response.isSuccessful) throw PlaybackError("Audio server returned HTTP ${response.code}.")
            val full=start==0L && end+1==length && response.code==200
            if (!full && response.header("Content-Range")!="bytes $start-$end/$length")
                throw PlaybackError("Invalid audio range.")
            val type=response.header("Content-Type").orEmpty()
            if (type.isNotEmpty() && !type.startsWith("audio/") && !type.startsWith("application/octet-stream"))
                throw PlaybackError("Server returned non-audio data.")
            response.body.byteStream().readNBytes((end-start+2).toInt())
        }
    }
}
private fun String.mediaLength()=java.net.URI(this).rawQuery?.split('&')
    ?.firstOrNull {it.startsWith("clen=")}?.substringAfter("=")?.toLongOrNull()

internal class Playback(val source:MediaReader, start:Double, gain:Double, silent:Boolean=false):AutoCloseable {
    private val p=checkNotNull(mpv.mpv_create())
    private var disposed=false
    private fun option(name:String,v:String){check(mpv.mpv_set_option_string(p,name,v)>=0){name}}
    init {
        try {
            option("config","no")
            option("load-scripts","no")
            option("ytdl","no")
            option("video","no")
            option("audio-display","no")
            option("terminal","no")
            option("idle","yes")
            option("cache","yes")
            option("demuxer-max-bytes","1048576")
            option("demuxer-max-back-bytes","262144")
            option("volume",(gain*100).toString())
            if(silent)option("ao","null")
            if(start>0)option("start",start.toString())
            check(mpv.mpv_initialize(p)>=0)
            check(mpv.mpv_stream_cb_add_ro(p,"luma",null,source.open)>=0)
            command("loadfile","luma://song")
        } catch(t:Throwable){close();throw t}
    }
    fun command(vararg args:String){check(mpv.mpv_command(p,StringArray(args))>=0)}
    fun set(key:String,value:String){mpv.mpv_set_property_string(p,key,value)}
    fun value(key:String):Double? {
        val v=mpv.mpv_get_property_string(p,key) ?: return null
        return try {v.getString(0).toDoubleOrNull()?.takeIf {it.isFinite()}} finally {mpv.mpv_free(v)}
    }
    fun event():Int{
        val e=mpv.mpv_wait_event(p,0.0)
        val kind=e.getInt(0)
        if(kind==7 && (e.getPointer(16)?.getInt(0)!=0 || source.failure.isNotEmpty())) return -1
        return kind
    }
    override fun close(){
        if(disposed)return
        disposed=true
        source.cancelled=true
        mpv.mpv_terminate_destroy(p)
        java.lang.ref.Reference.reachabilityFence(source)
    }
}

private fun JsonObject.text(k:String) = get(k)?.jsonPrimitive?.contentOrNull.orEmpty()
private fun JsonObject.number(k:String) = text(k).toDoubleOrNull()?.takeIf {it.isFinite()} ?: 0.0

private suspend fun serve() = coroutineScope {
    // Load the decoder while the first link is being resolved.
    launch(Dispatchers.IO) { runCatching { mpv } }
    val resolver = MusicResolver()
    val input = Channel<String>(64)
    thread(isDaemon=true,name="Luma controls"){
        try {
            System.`in`.bufferedReader(Charsets.UTF_8).forEachLine {
                if(it.length<=2048)runBlocking { input.send(it) }
            }
        } finally { input.close() }
    }
    var player:Playback?=null
    var lookup:Deferred<Result<MediaReader>>?=null
    var request=""
    var id=""
    var volume=0.75
    var pos=0.0
    var duration=0.0
    var paused=false
    var started=false
    var renewed=false
    var tick=0L
    fun emit(event:String, detail:String="") {
        println(buildJsonObject{
            put("request",request);put("event",event);put("time",pos)
            put("duration",duration);put("detail",detail)
        })
        System.out.flush()
    }
    fun stop(){
        lookup?.cancel()
        lookup=null
        player?.close()
        player=null
        started=false
    }
    fun prepare(){
        val track=id
        lookup=async(Dispatchers.IO){runCatching{
            withTimeout(43000L){online(track,resolver)}
        }}
    }
    try {
        while(true){
            val line=withTimeoutOrNull(80L){input.receiveCatching()}
            if(line?.isClosed==true)break
            val msg=line?.getOrNull()?.let {runCatching{Json.parseToJsonElement(it).jsonObject}.getOrNull()}
            if(msg!=null){
                val op=msg.text("op")
                if(op=="prime" && msg.text("request")=="0"){
                    resolver.prime(msg.text("id"))
                }else if(op=="load"){
                    if(!msg.text("id").matches(Regex("[A-Za-z0-9_-]{11}")))continue
                    stop()
                    request=msg.text("request")
                    id=msg.text("id")
                    volume=msg.number("volume").coerceIn(0.0,1.0)
                    pos=msg.number("time").coerceIn(0.0,86400.0)
                    duration=0.0
                    paused=false
                    renewed=false
                    prepare()
                }else if(request==msg.text("request")){
                    when(op){
                        "pause","play" -> {
                            paused=op=="pause"
                            player?.set("pause",if(paused)"yes" else "no")
                            if(started)emit(if(paused)"paused" else "playing")
                        }
                        "volume"->{volume=msg.number("volume").coerceIn(0.0,1.0);player?.set("volume",(volume*100).toString())}
                        "seek"->{pos=msg.number("time").coerceIn(0.0,86400.0);player?.set("time-pos",pos.toString())}
                        "prime"->if(started) resolver.prime(msg.text("id"))
                        "release"->stop()
                    }
                }
            }
            val job=lookup
            if(job!=null && job.isCompleted){
                lookup=null
                val result=job.await()
                if(result.isFailure){
                    emit("error",(result.exceptionOrNull() as? PlaybackError)?.message ?: "InnerTubeX could not resolve audio for this track.")
                    continue
                }
                try {
                    player=Playback(result.getOrThrow(),pos,volume)
                    if(paused)player?.set("pause","yes")
                } catch(t:Throwable){emit("error","Windows audio could not start. Extract the entire portable folder.");continue}
            }
            val p=player ?: continue
            while(true){
                val event=p.event()
                if(event==0)break
                if(event==7||event<0){
                    val error=p.source.failure
                    val early=duration>0 && pos+2.0<duration
                    // A URL can expire between successful range requests. Only
                    // refresh once, for the same guest session and song.
                    val interruptedLink=started && pos>0 &&
                        (error.contains("HTTP 403") || error.contains("HTTP 410"))
                    stop()
                    if(event==7&&!early){emit("ended")}
                    else if(!renewed && (interruptedLink || !error.contains("HTTP"))){
                        renewed=true
                        prepare()
                    }else emit("error",error.ifEmpty{"Audio stopped before the end of the song."})
                    break
                }
                if(event==21){
                    duration=p.value("duration") ?: duration
                    pos=p.value("time-pos") ?: pos
                    started=true
                    emit(if(paused)"paused" else "playing")
                }
            }
            if(player===p && started && !paused && System.nanoTime()-tick>=400000000L){
                tick=System.nanoTime()
                pos=p.value("time-pos") ?: pos
                if(duration==0.0)duration=p.value("duration") ?: 0.0
                emit("time")
            }
        }
    } finally {stop();resolver.close();http.dispatcher.executorService.shutdown()}
}

private fun verify(){
    // 12 seconds of PCM through the real decoder, clock and audio-only output.
    val n=12*44100
    val wav=java.nio.ByteBuffer.allocate(44+2*n).order(java.nio.ByteOrder.LITTLE_ENDIAN)
    fun tag(s:String){wav.put(s.toByteArray())}
    tag("RIFF");wav.putInt(36+2*n);tag("WAVEfmt ");wav.putInt(16);wav.putShort(1);wav.putShort(1)
    wav.putInt(44100);wav.putInt(88200);wav.putShort(2);wav.putShort(16);tag("data");wav.putInt(n*2)
    repeat(n){wav.putShort((1000*kotlin.math.sin(it*0.031)).toInt().toShort())}
    var interrupted=false
    var retried=false
    val test=MediaReader(wav.capacity().toLong(),524288L){start,end->
        if(start==0L)check(end==65535L)
        if(start>=441000 && !interrupted){interrupted=true;throw EOFException()}
        if(interrupted)retried=true
        wav.array().copyOfRange(start.toInt(),end.toInt()+1)
    }
    MusicResolver().close()
    Playback(test,0.0,0.4,true).use { p ->
        var max=0.0
        val deadline=System.nanoTime()+30_000_000_000L
        while(System.nanoTime()<deadline){
            val event=p.event()
            check(event>=0)
            max=maxOf(max,p.value("time-pos")?:0.0)
            if(event==7){
                check(max>11 && retried)
                println("libmpv reached $max seconds and recovered the interrupted range.")
                return
            }
            Thread.sleep(30)
        }
        error("Audio clock stopped")
    }
}
fun main(args:Array<String>){
    if(args.contentEquals(arrayOf("--self-test")))verify() else runBlocking {serve()}
}
