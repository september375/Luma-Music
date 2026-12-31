package io.shadowshady.lumamusic

import android.graphics.BitmapFactory
import android.util.Base64
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import io.github.neoruaa.glasmio.core.GlasmioTheme
import io.github.neoruaa.glasmio.core.GlassAppearance
import io.github.neoruaa.glasmio.glass.GlasmioBackdropHost
import io.github.neoruaa.glasmio.glass.GlassSurface
import io.github.neoruaa.glasmio.ui.GlasmioCard
import io.github.neoruaa.glasmio.ui.GlasmioSegmentedControl
import io.github.neoruaa.glasmio.ui.GlasmioSheetSurface
import io.github.neoruaa.glasmio.ui.GlasmioSlider
import io.github.neoruaa.glasmio.ui.GlasmioSwitch
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.roundToInt

// A single transparent WebView retains the text, full resolution artwork,
// keyboard, TalkBack nodes and player. Compose draws behind those foregrounds.
// Coordinates are local to the WebView, never screen or status-bar coordinates.
internal class GlasmioScene(
    private val activity: MainActivity,
    private val send: (Int, Float) -> Unit
) {
    private data class Part(
        val id: Int, val role: String, val left: Int, val top: Int,
        val width: Int, val height: Int, val radius: Float,
        val value: Float, val count: Int
    ) {
        val control get() = role == "switch" || role == "slider" || role == "segments"
        fun hits(x: Float, y: Float) =
            x >= left && x < left + width && y >= top && y < top + height
    }

    private data class Art(val colors: List<Color>, val image: ImageBitmap?, val immersive: Boolean)
    private var art by mutableStateOf(Art(listOf(Color(0xff784781), Color(0xff22618d)), null, false))
    private var parts by mutableStateOf(emptyList<Part>())
    private var diffusion by mutableFloatStateOf(.5f)
    private var frost by mutableFloatStateOf(18f)
    private var accent by mutableStateOf(Color(0xffff6684))
    private var layer: ComposeView? = null
    private var web: WebView? = null
    private var drag: Part? = null
    private var start: MotionEvent? = null
    // The host constructs this object before Activity.attach supplies a base context.
    private val slop by lazy { ViewConfiguration.get(activity).scaledTouchSlop }

    @Composable
    private fun Artwork(sample: Art) {
        val tones = sample.colors
        Box(Modifier.fillMaxSize().background(Color(0xff0d0b1c))) {
            sample.image?.let { image ->
                Image(image, null, Modifier.fillMaxSize().alpha(if (sample.immersive) .50f else .18f),
                    contentScale = ContentScale.Crop)
            }
            Canvas(Modifier.fillMaxSize()) {
                val w = size.width
                val h = size.height
                val span = size.maxDimension
                tones.forEachIndexed { i, c ->
                    val origin = when (i) {
                        0 -> Offset(.07f*w, .12f*h)
                        1 -> Offset(.98f*w, .39f*h)
                        2 -> Offset(.19f*w, .93f*h)
                        else -> Offset(.85f*w, 1.06f*h)
                    }
                    drawRect(Brush.radialGradient(
                        listOf(c.copy(alpha = if (sample.immersive) .28f else .49f), c.copy(alpha = 0f)),
                        center = origin, radius = span * .76f))
                }
                // Curved highlights provide material edges even with a monochrome cover.
                drawCircle(Brush.radialGradient(
                    .0f to Color.Transparent, .91f to tones.last().copy(alpha = .07f),
                    .99f to Color.White.copy(alpha = .10f), 1f to Color.Transparent,
                    center = Offset(-.17f*w, -.13f*h), radius = .64f*span
                ), radius = .64f*span, center = Offset(-.17f*w, -.13f*h))
                drawRect(Brush.verticalGradient(listOf(Color(0x4409051b), Color(0x81090714), Color(0x64070415))))
            }
        }
    }

    @Composable
    private fun Surface(part: Part) {
        val density = LocalDensity.current
        val width = with(density) { part.width.toDp() }
        val height = with(density) { part.height.toDp() }
        val shape = RoundedCornerShape(with(density) { part.radius.toDp() })
        val frame = Modifier.absoluteOffset { IntOffset(part.left, part.top) }
            .wrapContentSize(Alignment.TopStart, unbounded = true).requiredSize(width, height)
        when (part.role) {
            "switch" -> Box(frame, contentAlignment = Alignment.Center) {
                GlasmioSwitch(checked = part.value > .5f, onTintColor = accent,
                    onCheckedChange = { send(part.id, if (it) 1f else 0f) })
            }
            "slider" -> Box(frame, contentAlignment = Alignment.Center) {
                GlasmioSlider(value = part.value.coerceIn(0f, 1f),
                    onValueChange = { send(part.id, it) }, modifier = Modifier.fillMaxWidth(),
                    valueRange = 0f..1f, minimumTrackTintColor = accent)
            }
            "segments" -> {
                val choices = remember(part.count) { List(part.count) { it to "" } }
                GlasmioSegmentedControl(items = choices, selected = part.value.toInt(),
                    onSelected = { send(part.id, it.toFloat()) }, modifier = frame,
                    height = height, itemContent = { _, _ -> })
            }
            "sheet" -> GlasmioSheetSurface(modifier = frame, shape = shape,
                interactive = false, applyDragScale = false) {}
            // Cards share a single sampled scene. Never run a refraction shader per song.
            "card", "playing", "group" -> GlasmioCard(modifier = frame.alpha(
                if (part.role == "group") .55f else .73f
            )) {
                Box(Modifier.fillMaxSize().background(
                    if (part.role == "playing") accent.copy(alpha = .52f)
                    else Color.White.copy(alpha = .055f)))
            }
            else -> {
                val live = part.role in sampled
                GlassSurface(
                    modifier = frame, shape = shape, sampleBackdrop = live,
                    frostRadius = if (live) frost.dp else null,
                    opticalHighlightBoost = if (live) .28f else .12f,
                    preserveBackdropColors = true,
                    navigationSurfaceColor = when (part.role) {
                        "primary" -> accent.copy(alpha = .76f)
                        "pill" -> Color.White.copy(alpha = .13f)
                        "well" -> Color(0x68060616)
                        else -> null
                    }
                ) {}
            }
        }
    }

    @Composable
    private fun Content() {
        GlasmioTheme(isDark = true, appearance = GlassAppearance(glassDiffusion = diffusion)) {
            GlasmioBackdropHost(
                modifier = Modifier.fillMaxSize().clipToBounds(),
                sampledContent = {
                    Crossfade(art, animationSpec = tween(380), label = "album") { Artwork(it) }
                },
                overlayContent = {
                    parts.forEach { part -> key(part.id, part.role) { Surface(part) } }
                }
            )
        }
    }

    private fun thumbnail(value: String): ImageBitmap? {
        if (value.length !in 32..50000) return null
        val bytes = Base64.decode(value, Base64.NO_WRAP)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outMimeType != "image/jpeg" || bounds.outWidth !in 1..160 ||
            bounds.outHeight !in 1..160) return null
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    }

    fun update(view: WebView, state: JSONObject, palette: List<Color>): Boolean {
        val parent = view.parent as? FrameLayout ?: return false
        val vw = state.optDouble("w")
        val vh = state.optDouble("h")
        val mode = state.optString("mode")
        val array = state.optJSONArray("parts") ?: return false
        if (view.width <= 0 || view.height <= 0 || vw !in 120.0..10000.0 ||
            vh !in 80.0..10000.0 || array.length() > 48 || mode !in modes) return false
        // The keyboard may shorten the visual viewport without resizing the WebView.
        val scale = view.width / vw
        val density = view.resources.displayMetrics.density
        if (scale !in (.5 * density)..(2.0 * density)) return false
        val ids = mutableSetOf<Int>()
        val next = ArrayList<Part>(array.length())
        for (i in 0 until array.length()) {
            val a = array.getJSONArray(i)
            val id = a.getInt(0)
            val role = a.getString(1)
            if (id <= 0 || !ids.add(id) || role !in roles) return false
            val x = a.getDouble(2)
            val y = a.getDouble(3)
            val width = a.getDouble(4)
            val height = a.getDouble(5)
            val value = a.getDouble(7).toFloat()
            val count = a.getInt(8)
            if (x !in -vw..vw || y !in -vh..vh || width !in 1.0..vw+1 ||
                height !in 1.0..vh+1 || !value.isFinite() ||
                (role == "segments" && (count !in 2..6 || value !in 0f..(count-1).toFloat() ||
                    height * scale <= 5 * density))) return false
            next.add(Part(id, role, (x*scale).roundToInt(), (y*scale).roundToInt(),
                (width*scale).roundToInt().coerceAtLeast(1), (height*scale).roundToInt().coerceAtLeast(1),
                (a.getDouble(6).coerceIn(0.0, minOf(width, height)/2) * scale).toFloat(), value, count))
        }
        val image = if (state.has("art")) thumbnail(state.optString("art")) else art.image
        art = Art(palette, image, mode == "deck" || mode == "lyrics")
        val hex = state.optString("accent")
        if (hex.matches(Regex("#[a-fA-F0-9]{6}"))) accent = Color(android.graphics.Color.parseColor(hex))
        diffusion = state.optDouble("diffusion", .5).coerceIn(.0, 1.0).toFloat()
        frost = state.optDouble("frost", 18.0).coerceIn(0.0, 32.0).toFloat()
        val canvas = layer ?: ComposeView(activity).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            isFocusable = false
            setContent { Content() }
            parent.addView(this, parent.indexOfChild(view), FrameLayout.LayoutParams(view.width, view.height))
            layer = this
            web = view
            view.setBackgroundColor(android.graphics.Color.TRANSPARENT)
            view.setOnTouchListener { _, e -> handleTouch(e) }
        }
        if (canvas.layoutParams.width != view.width || canvas.layoutParams.height != view.height) {
            canvas.layoutParams = FrameLayout.LayoutParams(view.width, view.height)
        }
        canvas.x = view.x
        canvas.y = view.y
        canvas.visibility = View.VISIBLE
        parts = next
        return true
    }

    // Let Compose own a genuine switch/slider/segment gesture. All other input,
    // including typing, scrolling, deck swipes and accessibility, stays in Wry.
    private fun handleTouch(event: MotionEvent): Boolean {
        val canvas = layer ?: return false
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            clearTouch()
            if (!canvas.isShown) return false
            val part = parts.lastOrNull { it.control && it.hits(event.x, event.y) } ?: return false
            if (!canvas.dispatchTouchEvent(event)) return false
            drag = part
            start = MotionEvent.obtain(event)
            return true
        }
        if (drag == null) return false
        val down = start
        if (down != null && event.actionMasked == MotionEvent.ACTION_MOVE) {
            val dx = abs(event.x - down.x)
            val dy = abs(event.y - down.y)
            if (dy > slop && dy > dx) {
                val cancel = MotionEvent.obtain(event)
                cancel.action = MotionEvent.ACTION_CANCEL
                canvas.dispatchTouchEvent(cancel)
                cancel.recycle()
                web?.onTouchEvent(down)
                clearTouch()
                return false
            }
            if (dx > slop) { down.recycle(); start = null }
        }
        canvas.dispatchTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) clearTouch()
        return true
    }

    fun setProgress(id: Int, progress: Float) {
        if (!progress.isFinite() || drag?.id == id) return
        val index = parts.indexOfFirst { it.id == id && it.role == "slider" }
        if (index < 0 || parts[index].value == progress) return
        parts = parts.toMutableList().also { it[index] = it[index].copy(value = progress.coerceIn(0f, 1f)) }
    }

    private fun clearTouch() {
        drag = null
        start?.recycle()
        start = null
    }

    fun hide() {
        clearTouch()
        layer?.visibility = View.GONE
        parts = emptyList()
        art = art.copy(image = null)
    }

    fun destroy() {
        hide()
        web?.setOnTouchListener(null)
        web = null
        layer?.let {
            (it.parent as? FrameLayout)?.removeView(it)
            it.disposeComposition()
        }
        layer = null
    }

    private companion object {
        val sampled = setOf("bar", "player", "transport", "tools", "side", "search", "lyrics")
        val modes = setOf("page", "deck", "lyrics", "modal", "queue")
        val roles = setOf("switch", "slider", "segments", "sheet", "card", "playing", "group",
            "bar", "player", "transport", "tools", "side", "search", "lyrics", "primary", "pill", "well")
    }
}
