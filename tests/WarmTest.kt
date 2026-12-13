package io.shadowshady.lumamusic
import kotlinx.coroutines.*
fun main() = runBlocking {
    var count=0
    val gate=CompletableDeferred<Unit>()
    val start=CompletableDeferred<Unit>()
    val cache=PreparedTrack { id ->
        count++
        start.complete(Unit)
        gate.await()
        if (id.startsWith("z")) error("unavailable")
        AudioSource(id,emptyMap(),123,1024,"audio/webm")
    }
    val id="abcdefghijk"
    cache.prime(id)
    start.await()
    cache.prime(id)
    val tapped=async(start=CoroutineStart.UNDISPATCHED){cache.take(id)}
    check(!tapped.isCompleted)
    gate.complete(Unit)
    check(tapped.await()?.url==id && count==1)
    check(cache.take(id)==null)
    cache.prime("zzzzzzzzzzz")
    check(cache.take("zzzzzzzzzzz")==null)
    cache.prime(id)
    check(cache.take("abcdefghij2")==null)
    cache.close()
    println("Kotlin lookup reuse, single consumption, mismatch and failure passed")
}
