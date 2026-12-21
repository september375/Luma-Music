package io.shadowshady.lumamusic

import android.app.AlertDialog
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.webkit.WebView
import android.widget.ImageView
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.concurrent.thread

class Gallery(private val activity: MainActivity) {
    private var reply: JavaScriptReplyProxy? = null
    private var shortcut = false
    private val picker = activity.registerForActivityResult(PickVisualMedia()) { uri ->
        if (uri == null) finish()
        else if (reply != null) {
            val pin = shortcut
            thread(name = "Luma photo") {
                try {
                    val photo = square(uri, if (pin) 192 else 2048)
                    val data = if (pin) "" else ByteArrayOutputStream().use {
                        check(photo.compress(Bitmap.CompressFormat.JPEG, 96, it))
                        Base64.encodeToString(it.toByteArray(), Base64.NO_WRAP)
                    }
                    activity.runOnUiThread {
                        if (!activity.isDestroyed && !activity.isFinishing) {
                            if (pin) confirm(photo) else finish("image", data)
                        }
                    }
                } catch (_: Exception) {
                    activity.runOnUiThread { finish("error", "Could not read this photo. Try another image.") }
                }
            }
        }
    }

    fun attach(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(view, "LumaGallery",
            setOf("https://tauri.localhost", "http://tauri.localhost")) { _, msg, _, main, proxy ->
            if (!main || reply != null || msg.data !in listOf("cover", "icon")) return@addWebMessageListener
            reply = proxy
            shortcut = msg.data == "icon"
            try {
                if (shortcut && activity.getSystemService(ShortcutManager::class.java)?.isRequestPinShortcutSupported != true)
                    finish("error", "Your launcher does not support custom shortcuts.")
                else picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))
            } catch (_: Exception) { finish("error", "Photo picker unavailable.") }
        }
    }

    private fun finish(key: String = "cancel", value: String = "") {
        val target = reply
        reply = null
        if (!activity.isDestroyed) target?.postMessage(JSONObject().put(key, value).toString())
    }

    private fun square(uri: Uri, size: Int): Bitmap {
        val resolver = activity.contentResolver
        val image = if (Build.VERSION.SDK_INT >= 28) {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val edge = maxOf(info.size.width, info.size.height)
                val shortEdge = minOf(info.size.width, info.size.height)
                val ratio = minOf(1.0, size.toDouble() / shortEdge, 3072.0 / edge)
                decoder.setTargetSize(maxOf(1, (info.size.width * ratio).toInt()), maxOf(1, (info.size.height * ratio).toInt()))
            }
        } else {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) }
            opts.inJustDecodeBounds = false
            opts.inSampleSize = 1
            while (maxOf(opts.outWidth, opts.outHeight) / opts.inSampleSize > minOf(3072, size * 2)) opts.inSampleSize *= 2
            requireNotNull(resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) })
        }
        val side = minOf(image.width, image.height)
        val crop = Bitmap.createBitmap(image, (image.width-side)/2, (image.height-side)/2, side, side)
        if (crop !== image) image.recycle()
        if (side <= size) return crop
        val result = Bitmap.createScaledBitmap(crop, size, size, true)
        if (result !== crop) crop.recycle()
        return result
    }

    private fun confirm(photo: Bitmap) {
        val manager = activity.getSystemService(ShortcutManager::class.java) ?: return finish("error", "No launcher available.")
        val id = "luma-photo"
        val pinned = runCatching { manager.pinnedShortcuts.any { it.id == id } }.getOrDefault(false)
        val preview = ImageView(activity).apply {
            setImageBitmap(photo)
            adjustViewBounds = true
            maxHeight = (148 * resources.displayMetrics.density).toInt()
            setPadding(0, 24, 0, 24)
        }
        AlertDialog.Builder(activity).setTitle("Luma Music").setView(preview)
            .setNegativeButton("Cancel") { _, _ -> finish() }
            .setOnCancelListener { finish() }
            .setPositiveButton(if (pinned) "Update icon" else "Add to Home screen") { _, _ ->
                try {
                    val info = ShortcutInfo.Builder(activity, id)
                        .setShortLabel("Luma Music")
                        .setIcon(Icon.createWithBitmap(photo))
                        .setIntent(Intent(activity, MainActivity::class.java).apply {
                            action = Intent.ACTION_MAIN
                            addCategory(Intent.CATEGORY_LAUNCHER)
                            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
                        }).build()
                    if (pinned) {
                        check(manager.updateShortcuts(listOf(info)))
                        finish("message", "Home screen icon updated.")
                    } else {
                        check(manager.requestPinShortcut(info, null))
                        finish()
                    }
                } catch (_: Exception) { finish("error", "Could not set the icon. Try again later.") }
            }.show()
    }
}
