package io.shadowshady.lumamusic

import android.net.Uri
import android.webkit.WebView
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import org.json.JSONArray
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

// The web UI only gets playlist metadata. Google credentials never enter JS.
class PlaylistAccess(private val activity: MainActivity) {
    private var reply: JavaScriptReplyProxy? = null
    private var request = ""
    private var playlist = ""
    private var page = ""
    private val auth by lazy { Identity.getAuthorizationClient(activity) }
    private val consent = activity.registerForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult()
    ) { result ->
        val data = result.data
        if (data == null) fail("Google sign-in cancelled.")
        else try {
            read(auth.getAuthorizationResultFromIntent(data).accessToken)
        } catch (_: Exception) { fail("Google did not grant playlist access.") }
    }

    fun attach(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val origins = setOf("https://tauri.localhost","http://tauri.localhost")
        WebViewCompat.addWebMessageListener(view, "LumaPlaylists", origins) { _, message, _, main, proxy ->
            if (!main) return@addWebMessageListener
            val args = runCatching { JSONObject(message.data ?: "") }.getOrNull() ?: return@addWebMessageListener
            val id = args.optString("request")
            if (reply != null) {
                proxy.postMessage(JSONObject().put("request",id).put("error","Another Google request is running.").toString())
                return@addWebMessageListener
            }
            request = id
            reply = proxy
            playlist = args.optString("playlist")
            page = args.optString("page")
            if (!playlist.matches(Regex("[a-zA-Z0-9_-]{0,150}")) || page.length > 4096) {
                fail("Invalid playlist request.")
                return@addWebMessageListener
            }
            val options = AuthorizationRequest.builder()
                .setRequestedScopes(listOf(Scope("https://www.googleapis.com/auth/youtube.readonly"))).build()
            try {
                auth.authorize(options).addOnSuccessListener { grant ->
                    val intent = grant.pendingIntent
                    if (grant.hasResolution() && intent != null) {
                        try { consent.launch(IntentSenderRequest.Builder(intent).build()) }
                        catch (_: Exception) { fail("Could not open Google consent.") }
                    } else read(grant.accessToken)
                }.addOnFailureListener { fail("Sign-in failed. Check Google Play services and the registered APK signing certificate.") }
            } catch (_: Exception) { fail("Google Play services unavailable.") }
        }
    }

    private fun finish(result: JSONObject) {
        val target = reply
        reply = null
        target?.postMessage(result.put("request",request).toString())
    }
    private fun fail(message: String) = finish(JSONObject().put("error",message))

    private fun read(token: String?) {
        if (token.isNullOrBlank()) { fail("Google did not grant playlist access."); return }
        val lists = playlist.isEmpty()
        val uri = Uri.parse("https://www.googleapis.com/youtube/v3/" + if (lists) "playlists" else "playlistItems")
            .buildUpon().appendQueryParameter("part","snippet").appendQueryParameter("maxResults","50")
        if (lists) uri.appendQueryParameter("mine","true") else uri.appendQueryParameter("playlistId",playlist)
        if (page.isNotEmpty()) uri.appendQueryParameter("pageToken",page)
        Thread {
            try {
                val connection = URL(uri.build().toString()).openConnection() as HttpsURLConnection
                val result = try {
                    connection.instanceFollowRedirects = false
                    connection.useCaches = false
                    connection.connectTimeout = 15000
                    connection.readTimeout = 20000
                    connection.setRequestProperty("Authorization","Bearer $token")
                    if (connection.responseCode != 200) {
                        val code = connection.responseCode
                        activity.runOnUiThread { fail("Google returned HTTP $code. Check YouTube Data API access and consent.") }
                        return@Thread
                    }
                    JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
                } finally { connection.disconnect() }
                val items = JSONArray()
                val input = result.optJSONArray("items") ?: JSONArray()
                for (i in 0 until input.length()) {
                    val row = input.getJSONObject(i)
                    val info = row.getJSONObject("snippet")
                    val id = if (lists) row.optString("id") else info.optJSONObject("resourceId")?.optString("videoId") ?: ""
                    val title = info.optString("title")
                    if (id.isBlank() || title.isBlank() || (!lists && !info.has("videoOwnerChannelTitle"))) continue
                    items.put(JSONObject().put("id",id).put("title",title)
                        .put("artist",info.optString("videoOwnerChannelTitle")))
                }
                val pageData = JSONObject().put("items",items).put("next",result.optString("nextPageToken"))
                    .put("skipped",input.length()-items.length())
                activity.runOnUiThread { finish(pageData) }
            } catch (_: Exception) { activity.runOnUiThread { fail("Could not read Google playlists. Check your connection.") } }
        }.start()
    }
}
