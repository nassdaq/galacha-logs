package com.galacha.reactnative

import android.graphics.Bitmap
import java.io.ByteArrayOutputStream

enum class FrameType { SNAPSHOT, DIFF }

data class FrameResult(
  val type: FrameType,
  val x: Int,
  val y: Int,
  val width: Int,
  val height: Int,
  val format: String,
  val data: ByteArray,
)

class FrameDiffer {
  private var previousPixels: IntArray? = null
  private var prevWidth = 0
  private var prevHeight = 0
  private val blockSize = 16
  private val skipThreshold = 0.01
  private val fullThreshold = 0.30

  fun reset() {
    previousPixels = null
  }

  fun diff(jpegBytes: ByteArray, bitmap: Bitmap, width: Int, height: Int): FrameResult? {
    val currentPixels = IntArray(width * height)
    bitmap.getPixels(currentPixels, 0, width, 0, 0, width, height)

    val prev = previousPixels
    if (prev == null || prevWidth != width || prevHeight != height) {
      previousPixels = currentPixels
      prevWidth = width
      prevHeight = height
      return FrameResult(FrameType.SNAPSHOT, 0, 0, width, height, "jpeg", jpegBytes)
    }

    val blocksX = (width + blockSize - 1) / blockSize
    val blocksY = (height + blockSize - 1) / blockSize
    val changed = Array(blocksY) { BooleanArray(blocksX) }
    var changedCount = 0
    val totalBlocks = blocksX * blocksY

    for (by in 0 until blocksY) {
      for (bx in 0 until blocksX) {
        if (isBlockChanged(prev, currentPixels, bx, by, width, height)) {
          changed[by][bx] = true
          changedCount++
        }
      }
    }

    previousPixels = currentPixels
    val changeRatio = changedCount.toDouble() / totalBlocks

    if (changeRatio < skipThreshold) return null

    if (changeRatio > fullThreshold) {
      return FrameResult(FrameType.SNAPSHOT, 0, 0, width, height, "jpeg", jpegBytes)
    }

    // Find bounding rect
    var minBx = blocksX; var maxBx = 0; var minBy = blocksY; var maxBy = 0
    for (by in 0 until blocksY) {
      for (bx in 0 until blocksX) {
        if (changed[by][bx]) {
          minBx = minOf(minBx, bx); maxBx = maxOf(maxBx, bx)
          minBy = minOf(minBy, by); maxBy = maxOf(maxBy, by)
        }
      }
    }

    val cropX = minBx * blockSize
    val cropY = minBy * blockSize
    val cropW = minOf((maxBx + 1) * blockSize, width) - cropX
    val cropH = minOf((maxBy + 1) * blockSize, height) - cropY

    return try {
      val cropped = Bitmap.createBitmap(bitmap, cropX, cropY, cropW, cropH)
      val stream = ByteArrayOutputStream()
      cropped.compress(Bitmap.CompressFormat.PNG, 100, stream)
      cropped.recycle()
      FrameResult(FrameType.DIFF, cropX, cropY, cropW, cropH, "png", stream.toByteArray())
    } catch (e: Exception) {
      FrameResult(FrameType.SNAPSHOT, 0, 0, width, height, "jpeg", jpegBytes)
    }
  }

  private fun isBlockChanged(prev: IntArray, curr: IntArray, bx: Int, by: Int, width: Int, height: Int): Boolean {
    val startX = bx * blockSize
    val startY = by * blockSize
    val endX = minOf(startX + blockSize, width)
    val endY = minOf(startY + blockSize, height)
    val step = 4
    for (y in startY until endY step step) {
      for (x in startX until endX step step) {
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
}
