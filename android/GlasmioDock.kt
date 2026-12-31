package io.shadowshady.lumamusic

import android.view.Gravity
import android.view.View
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.unit.dp
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.github.neoruaa.glasmio.core.GlasmioTheme
import io.github.neoruaa.glasmio.glass.GlasmioBackdropHost
import io.github.neoruaa.glasmio.icons.SfSymbol
import io.github.neoruaa.glasmio.ui.GlasmioNavigationBar
import io.github.neoruaa.glasmio.ui.GlasmioTabItem
import org.json.JSONObject
import kotlin.math.roundToInt

// The navigation bar sits above Wry. The rest of the glass is composed
// below the transparent web content, with a shared, origin-checked bridge.
class GlasmioDock(private val activity: MainActivity) {
    private val items = listOf(
        GlasmioTabItem(0, "Home", SfSymbol.HouseFilled),
        GlasmioTabItem(1, "Discover", SfSymbol.Safari),
        GlasmioTabItem(3, "Library", SfSymbol.MusicNoteSquareStackFilled),
        GlasmioTabItem(10, "Settings", SfSymbol.Settings),
        GlasmioTabItem(2, "Search", SfSymbol.Search)
    )
    private var selected by mutableIntStateOf(0)
    private var colors by mutableStateOf(listOf(Color(0xff7467b5), Color(0xff386977)))
    private var layer: ComposeView? = null
    private var reply: JavaScriptReplyProxy? = null
    private var generation = 0
    private val scene = GlasmioScene(activity) { id, value ->
        if (value.isFinite() && !activity.isDestroyed) {
            reply?.postMessage("""{"control":$id,"value":$value,"generation":$generation}""")
        }
    }

    @Composable
    private fun Dock() {
        GlasmioTheme(isDark = true) {
            val expanded = remember { mutableFloatStateOf(0f) }
            // The sampled layer is a translucent album-colour strip, separate
            // from the interactive lens. Never copy or read back a WebView.
            val tint = remember(colors) {
                Brush.horizontalGradient(colors.map { it.copy(alpha = .37f) })
            }
            GlasmioBackdropHost(
                modifier = Modifier.fillMaxSize(),
                sampledContent = {
                    Box(Modifier.align(Alignment.Center).fillMaxWidth().height(58.dp)
                        .background(tint, CircleShape))
                },
                overlayContent = {
                    GlasmioNavigationBar(
                        items = items, selectedKey = selected,
                        onSelected = ::choose, onReselect = ::choose, onExpand = {},
                        compactProgress = expanded, compactSize = 48.dp,
                        modifier = Modifier.align(Alignment.Center).fillMaxWidth()
                    )
                }
            )
        }
    }

    private fun choose(key: Int) {
        if (layer?.visibility == View.VISIBLE && items.any { it.key == key }) {
            reply?.postMessage("""{"tab":$key,"generation":$generation}""")
        }
    }

    fun attach(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val origins = setOf("https://tauri.localhost", "http://tauri.localhost")
        WebViewCompat.addWebMessageListener(view, "LumaGlasmio", origins) { _, msg, _, main, proxy ->
            if (!main || activity.isDestroyed) return@addWebMessageListener
            val text = msg.data ?: return@addWebMessageListener
            if (text.length > 64000) return@addWebMessageListener
            val data = runCatching { JSONObject(text) }.getOrNull() ?: return@addWebMessageListener
            if (data.has("seek")) {
                if (data.optInt("generation") == generation) {
                    scene.setProgress(data.optInt("seek"), data.optDouble("progress").toFloat())
                }
                return@addWebMessageListener
            }
            generation = data.optInt("generation")
            reply = proxy
            val palette = data.optJSONArray("palette")
            val shades = (0 until minOf(4, palette?.length() ?: 0)).mapNotNull {
                val hex = palette?.optString(it) ?: return@mapNotNull null
                if (hex.matches(Regex("#[A-Fa-f0-9]{6}"))) Color(android.graphics.Color.parseColor(hex)) else null
            }
            if (shades.size >= 2) colors = shades
            val enabled = view.isHardwareAccelerated && view.isAttachedToWindow
            val page = data.optJSONObject("stage")
            val ready = enabled && page != null && runCatching {
                scene.update(view, page, colors)
            }.getOrDefault(false)
            if (!ready) scene.hide()
            val ok = enabled && data.optBoolean("show") &&
                runCatching { place(view, data) }.getOrDefault(false)
            if (!ok) layer?.visibility = View.GONE
            proxy.postMessage("""{"visible":$ok,"scene":$ready,"generation":$generation}""")
        }
    }

    private fun place(web: WebView, data: JSONObject): Boolean {
        val root = activity.findViewById<FrameLayout>(android.R.id.content) ?: return false
        val w = web.width
        val h = web.height
        val x = data.optDouble("x")
        val y = data.optDouble("y")
        val width = data.optDouble("width")
        val density = root.resources.displayMetrics.density
        if (w <= 0 || h <= 0 || x !in 0.0..0.45 || width !in 0.2..1.0 ||
            y !in 0.52..1.0 || x + width > 1.01 || w * width < 265 * density) return false
        selected = data.optInt("tab", -1).takeIf { k -> items.any { it.key == k } } ?: -1
        val a = IntArray(2)
        val b = IntArray(2)
        web.getLocationInWindow(a)
        root.getLocationInWindow(b)
        val params = FrameLayout.LayoutParams((w * width).roundToInt(), (64 * density).roundToInt(),
            Gravity.TOP or Gravity.LEFT)
        params.leftMargin = a[0] - b[0] + (w * x).roundToInt()
        params.topMargin = a[1] - b[1] + (h * y - params.height / 2.0).roundToInt()
        val dock = layer ?: ComposeView(activity).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent { Dock() }
            root.addView(this, params)
            layer = this
        }
        val old = dock.layoutParams as FrameLayout.LayoutParams
        if (old.topMargin != params.topMargin || old.leftMargin != params.leftMargin ||
            old.height != params.height || old.width != params.width) dock.layoutParams = params
        dock.visibility = View.VISIBLE
        return true
    }

    fun destroy() {
        reply = null
        scene.destroy()
        layer?.let {
            (it.parent as? FrameLayout)?.removeView(it)
            it.disposeComposition()
        }
        layer = null
    }
}
