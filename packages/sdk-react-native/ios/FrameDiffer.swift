import UIKit

enum FrameType {
  case snapshot
  case diff
}

struct FrameResult {
  let type: FrameType
  let x: Int
  let y: Int
  let width: Int
  let height: Int
  let format: String
  let data: Data
}

final class FrameDiffer {
  private var previousPixels: [UInt8]?
  private var previousWidth: Int = 0
  private var previousHeight: Int = 0
  private let blockSize = 16
  private let changeThresholdSkip: Double = 0.03   // <3% = skip (more aggressive dedup)
  private let changeThresholdFull: Double = 0.50    // >50% = full snapshot (prefer diffs longer)

  func reset() {
    previousPixels = nil
  }

  /// Returns nil if frame should be skipped (no meaningful change)
  func diff(currentJpeg: Data, width: Int, height: Int) -> FrameResult? {
    guard let cgImage = UIImage(data: currentJpeg)?.cgImage else {
      return FrameResult(type: .snapshot, x: 0, y: 0, width: width, height: height, format: "jpeg", data: currentJpeg)
    }

    let currentPixels = getPixels(from: cgImage, width: width, height: height)

    guard let prevPixels = previousPixels, previousWidth == width, previousHeight == height else {
      // First frame or resolution changed — send full snapshot
      previousPixels = currentPixels
      previousWidth = width
      previousHeight = height
      return FrameResult(type: .snapshot, x: 0, y: 0, width: width, height: height, format: "jpeg", data: currentJpeg)
    }

    // Block-level comparison
    let blocksX = (width + blockSize - 1) / blockSize
    let blocksY = (height + blockSize - 1) / blockSize
    var changedBlocks = Array(repeating: Array(repeating: false, count: blocksX), count: blocksY)
    var changedCount = 0
    let totalBlocks = blocksX * blocksY

    for by in 0..<blocksY {
      for bx in 0..<blocksX {
        if isBlockChanged(prevPixels, currentPixels, bx: bx, by: by, width: width, height: height) {
          changedBlocks[by][bx] = true
          changedCount += 1
        }
      }
    }

    previousPixels = currentPixels

    let changeRatio = Double(changedCount) / Double(totalBlocks)

    // Skip if nearly identical
    if changeRatio < changeThresholdSkip {
      return nil
    }

    // Full snapshot if too much changed
    if changeRatio > changeThresholdFull {
      return FrameResult(type: .snapshot, x: 0, y: 0, width: width, height: height, format: "jpeg", data: currentJpeg)
    }

    // Find bounding rect of changed blocks
    var minBx = blocksX, maxBx = 0, minBy = blocksY, maxBy = 0
    for by in 0..<blocksY {
      for bx in 0..<blocksX {
        if changedBlocks[by][bx] {
          minBx = min(minBx, bx)
          maxBx = max(maxBx, bx)
          minBy = min(minBy, by)
          maxBy = max(maxBy, by)
        }
      }
    }

    let cropX = minBx * blockSize
    let cropY = minBy * blockSize
    let cropW = min((maxBx + 1) * blockSize, width) - cropX
    let cropH = min((maxBy + 1) * blockSize, height) - cropY

    // Crop the changed region and encode as JPEG (much smaller than PNG for screen content)
    let cropRect = CGRect(x: cropX, y: cropY, width: cropW, height: cropH)
    if let croppedImage = cgImage.cropping(to: cropRect),
       let jpegData = UIImage(cgImage: croppedImage).jpegData(compressionQuality: 0.5) {
      return FrameResult(type: .diff, x: cropX, y: cropY, width: cropW, height: cropH, format: "jpeg", data: jpegData)
    }

    // Fallback to full snapshot
    return FrameResult(type: .snapshot, x: 0, y: 0, width: width, height: height, format: "jpeg", data: currentJpeg)
  }

  private func getPixels(from cgImage: CGImage, width: Int, height: Int) -> [UInt8] {
    let bytesPerRow = width * 4
    var pixels = [UInt8](repeating: 0, count: height * bytesPerRow)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let context = CGContext(
      data: &pixels,
      width: width,
      height: height,
      bitsPerComponent: 8,
      bytesPerRow: bytesPerRow,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
      return pixels
    }
    context.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
    return pixels
  }

  private func isBlockChanged(_ prev: [UInt8], _ curr: [UInt8], bx: Int, by: Int, width: Int, height: Int) -> Bool {
    let startX = bx * blockSize
    let startY = by * blockSize
    let endX = min(startX + blockSize, width)
    let endY = min(startY + blockSize, height)
    let bytesPerRow = width * 4
    // Sample a few pixels per block for speed (every 4th pixel)
    let step = 4
    for y in stride(from: startY, to: endY, by: step) {
      for x in stride(from: startX, to: endX, by: step) {
        let idx = (y * bytesPerRow) + (x * 4)
        if idx + 2 >= prev.count { continue }
        // Check RGB channels (skip alpha)
        let dr = abs(Int(curr[idx]) - Int(prev[idx]))
        let dg = abs(Int(curr[idx+1]) - Int(prev[idx+1]))
        let db = abs(Int(curr[idx+2]) - Int(prev[idx+2]))
        if dr + dg + db > 30 { return true }
      }
    }
    return false
  }
}
