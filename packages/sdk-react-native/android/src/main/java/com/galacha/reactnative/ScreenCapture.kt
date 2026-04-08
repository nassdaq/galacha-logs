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
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import java.io.ByteArrayOutputStream

class ScreenCapture(
  private val activity: Activity,
  private val fps: Double,
  private val quality: Int,
  private val scale: Float,
  private val maskTextInputs: Boolean,
  private val onFrame: (Map<String, Any>) -> Unit,
) : DefaultLifecycleObserver {

  val privacyMask = PrivacyMask(maskTextInputs)
  private val frameDiffer = FrameDiffer()

  private val captureThread = HandlerThread("GalachaCapture").apply { start() }
  private val captureHandler = Handler(captureThread.looper)
  private val mainHandler = Handler(activity.mainLooper)

  private var isRunning = false
  private var isPaused = false
  private var reusableBitmap: Bitmap? = null
  private val intervalMs = (1000.0 / fps.coerceIn(0.5, 4.0)).toLong()

  fun start() {
    if (isRunning) return
    isRunning = true
    isPaused = false
    ProcessLifecycleOwner.get().lifecycle.addObserver(this)
    scheduleNext()
  }

  fun stop() {
    isRunning = false
    ProcessLifecycleOwner.get().lifecycle.removeObserver(this)
    captureHandler.removeCallbacksAndMessages(null)
    reusableBitmap?.recycle()
    reusableBitmap = null
    frameDiffer.reset()
    captureThread.quitSafely()
  }

  fun setPrivacyMode(enabled: Boolean) {
    isPaused = enabled
  }

  override fun onStop(owner: LifecycleOwner) {
    isPaused = true
  }

  override fun onStart(owner: LifecycleOwner) {
    if (isRunning) {
      isPaused = false
      frameDiffer.reset()
    }
  }

  private fun scheduleNext() {
    if (!isRunning) return
    captureHandler.postDelayed({ captureFrame() }, intervalMs)
  }

  private fun captureFrame() {
    if (!isRunning || isPaused) {
      scheduleNext()
      return
    }

    val window = activity.window
    val decorView = window.decorView
    val width = (decorView.width * scale).toInt()
    val height = (decorView.height * scale).toInt()

    if (width <= 0 || height <= 0) {
      scheduleNext()
      return
    }

    // Reuse bitmap
    if (reusableBitmap == null || reusableBitmap!!.width != width || reusableBitmap!!.height != height) {
      reusableBitmap?.recycle()
      reusableBitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    }

    val bitmap = reusableBitmap!!
    val timestamp = System.currentTimeMillis()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // PixelCopy for API 26+
      try {
        val srcRect = Rect(0, 0, decorView.width, decorView.height)
        PixelCopy.request(window, srcRect, bitmap, { result ->
          if (result == PixelCopy.SUCCESS) {
            processFrame(bitmap, width, height, timestamp)
          }
          scheduleNext()
        }, captureHandler)
      } catch (e: Exception) {
        // Fallback to canvas draw
        drawViewToBitmap(decorView, bitmap, width, height)
        processFrame(bitmap, width, height, timestamp)
        scheduleNext()
      }
    } else {
      // Canvas fallback for API 24-25
      drawViewToBitmap(decorView, bitmap, width, height)
      processFrame(bitmap, width, height, timestamp)
      scheduleNext()
    }
  }

  private fun drawViewToBitmap(view: android.view.View, bitmap: Bitmap, width: Int, height: Int) {
    val canvas = Canvas(bitmap)
    val scaleX = width.toFloat() / view.width
    val scaleY = height.toFloat() / view.height
    canvas.scale(scaleX, scaleY)
    mainHandler.post {
      // Apply privacy masking
      privacyMask.applyMask(view)
      view.draw(canvas)
      privacyMask.removeMask(view)
    }
  }

  private fun processFrame(bitmap: Bitmap, width: Int, height: Int, timestamp: Long) {
    val stream = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.JPEG, quality, stream)
    val jpegBytes = stream.toByteArray()

    val result = frameDiffer.diff(jpegBytes, bitmap, width, height) ?: return

    val frameData = mutableMapOf<String, Any>(
      "timestamp" to timestamp,
      "width" to result.width,
      "height" to result.height,
      "format" to result.format,
      "data" to Base64.encodeToString(result.data, Base64.NO_WRAP),
    )

    if (result.type == FrameType.DIFF) {
      frameData["type"] = "screen_diff"
      frameData["x"] = result.x
      frameData["y"] = result.y
    } else {
      frameData["type"] = "screen_snapshot"
      frameData["x"] = 0
      frameData["y"] = 0
    }

    onFrame(frameData)
  }
}
