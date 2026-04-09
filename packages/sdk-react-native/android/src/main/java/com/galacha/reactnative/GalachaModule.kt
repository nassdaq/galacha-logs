package com.galacha.reactnative

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.util.Base64
import android.view.PixelCopy
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

class GalachaModule : Module() {
  private var captureThread: HandlerThread? = null
  private var captureHandler: Handler? = null
  private var isCapturing = false
  private var previousPixels: IntArray? = null
  private var prevWidth = 0
  private var prevHeight = 0
  private var frameCount = 0
  private val KEYFRAME_INTERVAL = 15 // send full snapshot every N frames (~5s at 3fps)

  override fun definition() = ModuleDefinition {
    Name("GalachaModule")

    Events("onScreenFrame")

    AsyncFunction("startScreenCapture") { config: Map<String, Any?> ->
      val fps = (config["fps"] as? Number)?.toDouble() ?: 2.0
      val quality = (config["quality"] as? Number)?.toInt() ?: 65
      val scale = (config["scale"] as? Number)?.toFloat() ?: 0.5f

      val activity = appContext.currentActivity ?: return@AsyncFunction

      isCapturing = true
      previousPixels = null
      captureThread = HandlerThread("GalachaCapture").apply { start() }
      captureHandler = Handler(captureThread!!.looper)

      val intervalMs = (1000.0 / fps.coerceIn(0.5, 4.0)).toLong()

      fun scheduleCapture() {
        captureHandler?.postDelayed({
          if (!isCapturing) return@postDelayed
          captureFrame(activity, quality, scale)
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
    }

    Function("setMaskViewTags") { _: List<Int> -> }
    Function("setPrivacyMode") { _: Boolean -> }
  }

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

    // JPEG is the right format: fast encode, small size, visually perfect at 85%+
    val stream = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.JPEG, quality, stream)
    val imageBytes = stream.toByteArray()
    val format = "jpeg"

    // Get current pixels for diffing
    val currentPixels = IntArray(width * height)
    bitmap.getPixels(currentPixels, 0, width, 0, 0, width, height)

    frameCount++
    val forceKeyframe = frameCount % KEYFRAME_INTERVAL == 0

    val prev = previousPixels
    if (prev == null || prevWidth != width || prevHeight != height || forceKeyframe) {
      // Full snapshot: first frame, resolution change, or periodic keyframe
      previousPixels = currentPixels
      prevWidth = width
      prevHeight = height
      emitFrame("screen_snapshot", 0, 0, width, height, format, imageBytes, timestamp)
      return
    }

    // Block-level diff (16x16 blocks)
    val blockSize = 16
    val blocksX = (width + blockSize - 1) / blockSize
    val blocksY = (height + blockSize - 1) / blockSize
    var changedCount = 0
    var minBx = blocksX; var maxBx = 0; var minBy = blocksY; var maxBy = 0

    for (by in 0 until blocksY) {
      for (bx in 0 until blocksX) {
        if (isBlockChanged(prev, currentPixels, bx, by, width, height, blockSize)) {
          changedCount++
          minBx = minOf(minBx, bx); maxBx = maxOf(maxBx, bx)
          minBy = minOf(minBy, by); maxBy = maxOf(maxBy, by)
        }
      }
    }

    previousPixels = currentPixels
    val totalBlocks = blocksX * blocksY
    val changeRatio = changedCount.toDouble() / totalBlocks

    // Skip if <1% changed
    if (changeRatio < 0.01) return

    // Full snapshot if >30% changed
    if (changeRatio > 0.30) {
      emitFrame("screen_snapshot", 0, 0, width, height, format, imageBytes, timestamp)
      return
    }

    // Send diff region as PNG
    val cropX = minBx * blockSize
    val cropY = minBy * blockSize
    val cropW = minOf((maxBx + 1) * blockSize, width) - cropX
    val cropH = minOf((maxBy + 1) * blockSize, height) - cropY

    try {
      val cropped = Bitmap.createBitmap(bitmap, cropX, cropY, cropW, cropH)
      val diffStream = ByteArrayOutputStream()
      cropped.compress(Bitmap.CompressFormat.PNG, 100, diffStream)
      cropped.recycle()
      emitFrame("screen_diff", cropX, cropY, cropW, cropH, "png", diffStream.toByteArray(), timestamp)
    } catch (_: Exception) {
      emitFrame("screen_snapshot", 0, 0, width, height, format, imageBytes, timestamp)
    }

    bitmap.recycle()
  }

  private fun isBlockChanged(prev: IntArray, curr: IntArray, bx: Int, by: Int, width: Int, height: Int, blockSize: Int): Boolean {
    val startX = bx * blockSize
    val startY = by * blockSize
    val endX = minOf(startX + blockSize, width)
    val endY = minOf(startY + blockSize, height)
    for (y in startY until endY step 4) {
      for (x in startX until endX step 4) {
        val idx = y * width + x
        if (idx >= prev.size) continue
        val p = prev[idx]; val c = curr[idx]
        val dr = kotlin.math.abs((c shr 16 and 0xFF) - (p shr 16 and 0xFF))
        val dg = kotlin.math.abs((c shr 8 and 0xFF) - (p shr 8 and 0xFF))
        val db = kotlin.math.abs((c and 0xFF) - (p and 0xFF))
        if (dr + dg + db > 30) return true
      }
    }
    return false
  }

  private fun emitFrame(type: String, x: Int, y: Int, width: Int, height: Int, format: String, data: ByteArray, timestamp: Long) {
    sendEvent("onScreenFrame", mapOf(
      "type" to type,
      "timestamp" to timestamp,
      "x" to x,
      "y" to y,
      "width" to width,
      "height" to height,
      "format" to format,
      "data" to Base64.encodeToString(data, Base64.NO_WRAP)
    ))
  }
}
