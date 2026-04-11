package com.galacha.reactnative

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.util.Base64
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.ImageView
import android.widget.TextView
import android.widget.ScrollView
import android.widget.HorizontalScrollView
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

class GalachaModule : Module() {
  private var captureThread: HandlerThread? = null
  private var captureHandler: Handler? = null
  private var isCapturing = false
  private var captureMode = "pixel" // "pixel" or "semantic"

  // Pixel capture state
  private var previousPixels: IntArray? = null
  private var prevWidth = 0
  private var prevHeight = 0
  private var frameCount = 0
  private val KEYFRAME_INTERVAL = 15

  // Semantic capture state
  private var previousTreeHash = ""

  override fun definition() = ModuleDefinition {
    Name("GalachaModule")

    Events("onScreenFrame", "onViewTree", "onNativeTouch")

    AsyncFunction("startScreenCapture") { config: Map<String, Any?> ->
      val fps = (config["fps"] as? Number)?.toDouble() ?: 3.0
      val quality = (config["quality"] as? Number)?.toInt() ?: 85
      val scale = (config["scale"] as? Number)?.toFloat() ?: 1.0f
      captureMode = (config["mode"] as? String) ?: "pixel"

      val activity = appContext.currentActivity ?: return@AsyncFunction

      isCapturing = true
      previousPixels = null
      previousTreeHash = ""
      frameCount = 0
      captureThread = HandlerThread("GalachaCapture").apply { start() }
      captureHandler = Handler(captureThread!!.looper)

      val intervalMs = (1000.0 / fps.coerceIn(0.5, 10.0)).toLong()

      fun scheduleCapture() {
        captureHandler?.postDelayed({
          if (!isCapturing) return@postDelayed
          if (captureMode == "semantic") {
            captureViewTree(activity)
          } else {
            captureFrame(activity, quality, scale)
          }
          scheduleCapture()
        }, intervalMs)
      }
      scheduleCapture()
    }

    AsyncFunction("stopScreenCapture") {
      isCapturing = false
      captureHandler?.removeCallbacksAndMessages(null)
      captureThread?.quitSafely()
      captureThread = null
      captureHandler = null
      previousPixels = null
      previousTreeHash = ""
    }

    Function("startTouchCapture") {
      val activity = appContext.currentActivity ?: return@Function null
      activity.runOnUiThread {
        val decorView = activity.window.decorView
        // Throttle ACTION_MOVE to ~30Hz (33ms) — fast enough for smooth
        // trail rendering, light enough to avoid event floods on long drags.
        var lastMoveAt = 0L
        val moveThrottleMs = 33L
        decorView.setOnTouchListener { _, event ->
          val action = when (event.actionMasked) {
            android.view.MotionEvent.ACTION_DOWN -> "press"
            android.view.MotionEvent.ACTION_UP -> "release"
            android.view.MotionEvent.ACTION_CANCEL -> "release"
            android.view.MotionEvent.ACTION_MOVE -> {
              val now = System.currentTimeMillis()
              if (now - lastMoveAt >= moveThrottleMs) {
                lastMoveAt = now
                "move"
              } else null
            }
            else -> null
          }
          if (action != null) {
            // Reset throttle window on press so the first move fires immediately
            if (action == "press") lastMoveAt = 0L
            // Emit normalized [0-1] coordinates — device-independent,
            // matches any frame/canvas scale without conversion.
            val w = decorView.width.toFloat().coerceAtLeast(1f)
            val h = decorView.height.toFloat().coerceAtLeast(1f)
            val nx = (event.rawX / w).coerceIn(0f, 1f)
            val ny = (event.rawY / h).coerceIn(0f, 1f)
            sendEvent("onNativeTouch", mapOf(
              "action" to action,
              "x" to nx,
              "y" to ny,
              "normalized" to true,
              "timestamp" to System.currentTimeMillis()
            ))
          }
          false
        }
      }
      null
    }

    Function("stopTouchCapture") {
      val activity = appContext.currentActivity ?: return@Function null
      activity.runOnUiThread {
        activity.window.decorView.setOnTouchListener(null)
      }
      null
    }

    Function("setMaskViewTags") { _: List<Int> -> }
    Function("setPrivacyMode") { _: Boolean -> }
  }

  // ═══════════════════════════════════════════════════════════════
  // SEMANTIC CAPTURE — Native view tree serialization
  // ═══════════════════════════════════════════════════════════════

  private fun captureViewTree(activity: Activity) {
    try {
      val rootView = activity.window.decorView
      val timestamp = System.currentTimeMillis()

      // Must access view hierarchy on main thread
      activity.runOnUiThread {
        try {
          val tree = JSONObject()
          val nodes = JSONArray()
          serializeView(rootView, nodes, true)

          tree.put("type", "view_tree_snapshot")
          tree.put("timestamp", timestamp)
          tree.put("nodeCount", nodes.length())

          val display = activity.windowManager.defaultDisplay
          val metrics = android.util.DisplayMetrics()
          display.getMetrics(metrics)
          tree.put("screenWidth", metrics.widthPixels)
          tree.put("screenHeight", metrics.heightPixels)
          tree.put("density", metrics.density)
          tree.put("nodes", nodes)

          // Check if tree changed
          val hash = tree.toString().hashCode().toString()
          if (hash == previousTreeHash) return@runOnUiThread // No change
          previousTreeHash = hash

          // Convert to Map for Expo event
          sendEvent("onViewTree", jsonToMap(tree))
        } catch (_: Exception) { }
      }
    } catch (_: Exception) { }
  }

  private fun serializeView(view: View, nodes: JSONArray, maskInputs: Boolean) {
    val node = JSONObject()

    // ID
    node.put("id", view.hashCode())

    // Type
    node.put("type", getViewType(view))

    // Layout (absolute position on screen)
    val loc = IntArray(2)
    view.getLocationOnScreen(loc)
    node.put("x", loc[0])
    node.put("y", loc[1])
    node.put("w", view.width)
    node.put("h", view.height)

    // Visibility
    if (view.visibility != View.VISIBLE) {
      node.put("hidden", true)
    }
    if (view.alpha < 1f) {
      node.put("opacity", view.alpha)
    }

    // Background color
    val bg = view.background
    if (bg is android.graphics.drawable.ColorDrawable) {
      node.put("bgColor", String.format("#%06X", 0xFFFFFF and bg.color))
    }

    // Elevation / shadow
    if (view.elevation > 0) {
      node.put("elevation", view.elevation)
    }

    // Border radius (if available)
    if (bg is android.graphics.drawable.GradientDrawable) {
      try {
        val radii = bg.cornerRadii
        if (radii != null && radii.isNotEmpty()) {
          node.put("borderRadius", radii[0])
        }
      } catch (_: Exception) { }
    }

    // Text content
    if (view is TextView) {
      val text = view.text?.toString() ?: ""
      if (text.isNotEmpty()) {
        if (maskInputs && view is EditText) {
          node.put("text", "•".repeat(text.length.coerceAtMost(20)))
        } else {
          node.put("text", text.take(500)) // Cap text length
        }
      }
      node.put("fontSize", view.textSize / view.resources.displayMetrics.density)
      val color = view.currentTextColor
      node.put("textColor", String.format("#%06X", 0xFFFFFF and color))
      node.put("fontWeight", if (view.typeface?.isBold == true) "bold" else "normal")
    }

    // Image source
    if (view is ImageView) {
      node.put("hasImage", true)
      val drawable = view.drawable
      if (drawable != null) {
        node.put("imageWidth", drawable.intrinsicWidth)
        node.put("imageHeight", drawable.intrinsicHeight)
      }
    }

    // Scroll position
    if (view is ScrollView || view is HorizontalScrollView) {
      node.put("scrollX", view.scrollX)
      node.put("scrollY", view.scrollY)
    }

    // Clickable
    if (view.isClickable) {
      node.put("clickable", true)
    }

    // Children
    if (view is ViewGroup) {
      val childIds = JSONArray()
      for (i in 0 until view.childCount) {
        val child = view.getChildAt(i)
        if (child.visibility == View.VISIBLE || child.visibility == View.INVISIBLE) {
          childIds.put(child.hashCode())
          serializeView(child, nodes, maskInputs)
        }
      }
      if (childIds.length() > 0) {
        node.put("children", childIds)
      }
    }

    nodes.put(node)
  }

  private fun getViewType(view: View): String {
    return when {
      view is EditText -> "TextInput"
      view is TextView -> "Text"
      view is ImageView -> "Image"
      view is ScrollView -> "ScrollView"
      view is HorizontalScrollView -> "HScrollView"
      view is android.widget.Switch -> "Switch"
      view is android.widget.ProgressBar -> "ProgressBar"
      view.javaClass.simpleName.contains("ReactTextView") -> "Text"
      view.javaClass.simpleName.contains("ReactEditText") -> "TextInput"
      view.javaClass.simpleName.contains("ReactImageView") -> "Image"
      view.javaClass.simpleName.contains("ReactScrollView") -> "ScrollView"
      view.javaClass.simpleName.contains("ReactSwitch") -> "Switch"
      view is ViewGroup -> "View"
      else -> view.javaClass.simpleName
    }
  }

  private fun jsonToMap(json: JSONObject): Map<String, Any?> {
    val map = mutableMapOf<String, Any?>()
    val keys = json.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      val value = json.get(key)
      map[key] = when (value) {
        is JSONObject -> jsonToMap(value)
        is JSONArray -> jsonArrayToList(value)
        JSONObject.NULL -> null
        else -> value
      }
    }
    return map
  }

  private fun jsonArrayToList(arr: JSONArray): List<Any?> {
    val list = mutableListOf<Any?>()
    for (i in 0 until arr.length()) {
      val value = arr.get(i)
      list.add(when (value) {
        is JSONObject -> jsonToMap(value)
        is JSONArray -> jsonArrayToList(value)
        JSONObject.NULL -> null
        else -> value
      })
    }
    return list
  }

  // ═══════════════════════════════════════════════════════════════
  // PIXEL CAPTURE — Screenshots with diffing
  // ═══════════════════════════════════════════════════════════════

  private fun captureFrame(activity: Activity, quality: Int, scale: Float) {
    try {
      val decorView = activity.window.decorView
      val w = (decorView.width * scale).toInt()
      val h = (decorView.height * scale).toInt()
      if (w <= 0 || h <= 0) return

      val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        try {
          PixelCopy.request(activity.window, bitmap, { result ->
            if (result == PixelCopy.SUCCESS) {
              processFrame(bitmap, w, h, quality)
            } else {
              fallbackCapture(activity, bitmap, w, h, quality, scale)
            }
          }, captureHandler!!)
          return
        } catch (_: Exception) { }
      }
      fallbackCapture(activity, bitmap, w, h, quality, scale)
    } catch (_: Exception) { }
  }

  private fun fallbackCapture(activity: Activity, bitmap: Bitmap, w: Int, h: Int, quality: Int, scale: Float) {
    try {
      activity.runOnUiThread {
        try {
          val canvas = Canvas(bitmap)
          canvas.scale(scale, scale)
          activity.window.decorView.draw(canvas)
          processFrame(bitmap, w, h, quality)
        } catch (_: Exception) { }
      }
    } catch (_: Exception) { }
  }

  private fun processFrame(bitmap: Bitmap, width: Int, height: Int, quality: Int) {
    val timestamp = System.currentTimeMillis()
    val stream = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.JPEG, quality, stream)
    val imageBytes = stream.toByteArray()
    val format = "jpeg"

    val currentPixels = IntArray(width * height)
    bitmap.getPixels(currentPixels, 0, width, 0, 0, width, height)

    frameCount++
    val forceKeyframe = frameCount % KEYFRAME_INTERVAL == 0
    val prev = previousPixels

    if (prev == null || prevWidth != width || prevHeight != height || forceKeyframe) {
      previousPixels = currentPixels; prevWidth = width; prevHeight = height
      emitFrame("screen_snapshot", 0, 0, width, height, format, imageBytes, timestamp)
      return
    }

    // Block diff
    val bs = 16
    val bx = (width + bs - 1) / bs; val by = (height + bs - 1) / bs
    var changed = 0; var minBx = bx; var maxBx = 0; var minBy = by; var maxBy = 0
    for (r in 0 until by) for (c in 0 until bx) {
      if (blockChanged(prev, currentPixels, c, r, width, height, bs)) {
        changed++; minBx = minOf(minBx, c); maxBx = maxOf(maxBx, c); minBy = minOf(minBy, r); maxBy = maxOf(maxBy, r)
      }
    }
    previousPixels = currentPixels
    val ratio = changed.toDouble() / (bx * by)
    if (ratio < 0.03) return
    if (ratio > 0.50) { emitFrame("screen_snapshot", 0, 0, width, height, format, imageBytes, timestamp); return }

    val cx = minBx * bs; val cy = minBy * bs
    val cw = minOf((maxBx + 1) * bs, width) - cx; val ch = minOf((maxBy + 1) * bs, height) - cy
    try {
      val crop = Bitmap.createBitmap(bitmap, cx, cy, cw, ch)
      val ds = ByteArrayOutputStream(); crop.compress(Bitmap.CompressFormat.JPEG, 50, ds); crop.recycle()
      emitFrame("screen_diff", cx, cy, cw, ch, "jpeg", ds.toByteArray(), timestamp)
    } catch (_: Exception) { emitFrame("screen_snapshot", 0, 0, width, height, format, imageBytes, timestamp) }
    bitmap.recycle()
  }

  private fun blockChanged(prev: IntArray, curr: IntArray, bx: Int, by: Int, w: Int, h: Int, bs: Int): Boolean {
    val sx = bx * bs; val sy = by * bs
    for (y in sy until minOf(sy + bs, h) step 4) for (x in sx until minOf(sx + bs, w) step 4) {
      val i = y * w + x; if (i >= prev.size) continue
      val p = prev[i]; val c = curr[i]
      if (kotlin.math.abs((c shr 16 and 0xFF) - (p shr 16 and 0xFF)) +
          kotlin.math.abs((c shr 8 and 0xFF) - (p shr 8 and 0xFF)) +
          kotlin.math.abs((c and 0xFF) - (p and 0xFF)) > 30) return true
    }
    return false
  }

  private fun emitFrame(type: String, x: Int, y: Int, w: Int, h: Int, fmt: String, data: ByteArray, ts: Long) {
    sendEvent("onScreenFrame", mapOf(
      "type" to type, "timestamp" to ts, "x" to x, "y" to y,
      "width" to w, "height" to h, "format" to fmt,
      "data" to Base64.encodeToString(data, Base64.NO_WRAP)
    ))
  }
}
