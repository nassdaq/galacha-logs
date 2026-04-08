import UIKit

final class ScreenCapture {
  private let fps: Double
  private let quality: Double
  private let scale: Double
  private var timer: Timer?
  private var isRunning = false
  private var isPaused = false
  private let onFrame: ([String: Any]) -> Void
  let privacyMask: PrivacyMask
  private let frameDiffer: FrameDiffer
  private let captureQueue = DispatchQueue(label: "me.galacha.capture", qos: .utility)

  init(fps: Double, quality: Double, scale: Double, maskTextInputs: Bool, onFrame: @escaping ([String: Any]) -> Void) {
    self.fps = min(max(fps, 0.5), 4.0)
    self.quality = min(max(quality, 0.1), 1.0)
    self.scale = min(max(scale, 0.25), 1.0)
    self.onFrame = onFrame
    self.privacyMask = PrivacyMask(maskTextInputs: maskTextInputs)
    self.frameDiffer = FrameDiffer()

    NotificationCenter.default.addObserver(self, selector: #selector(appDidEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(appWillEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(memoryWarning), name: UIApplication.didReceiveMemoryWarningNotification, object: nil)
  }

  deinit {
    stop()
    NotificationCenter.default.removeObserver(self)
  }

  func start() {
    guard !isRunning else { return }
    isRunning = true
    isPaused = false
    let interval = 1.0 / fps
    timer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
      self?.captureFrame()
    }
  }

  func stop() {
    isRunning = false
    timer?.invalidate()
    timer = nil
    frameDiffer.reset()
  }

  func setPrivacyMode(_ enabled: Bool) {
    isPaused = enabled
  }

  private func captureFrame() {
    guard isRunning, !isPaused else { return }

    guard let window = Self.getKeyWindow() else { return }
    let bounds = window.bounds
    let captureScale = self.scale
    let quality = self.quality

    // Apply privacy masking on main thread
    let maskOverlay = privacyMask.createMaskOverlay(in: window)
    if let overlay = maskOverlay {
      window.addSubview(overlay)
    }

    let scaledSize = CGSize(
      width: bounds.width * captureScale,
      height: bounds.height * captureScale
    )

    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: scaledSize, format: format)

    let startTime = CACurrentMediaTime()

    let imageData = renderer.jpegData(withCompressionQuality: CGFloat(quality)) { ctx in
      ctx.cgContext.scaleBy(x: captureScale, y: captureScale)
      window.drawHierarchy(in: bounds, afterScreenUpdates: false)
    }

    // Remove mask overlay
    maskOverlay?.removeFromSuperview()

    let renderTime = CACurrentMediaTime() - startTime

    // Skip if render took too long (>16ms budget)
    if renderTime > 0.016 {
      return
    }

    let width = Int(scaledSize.width)
    let height = Int(scaledSize.height)
    let timestamp = Int(Date().timeIntervalSince1970 * 1000)

    // Run diffing on background queue
    captureQueue.async { [weak self] in
      guard let self = self else { return }
      let result = self.frameDiffer.diff(currentJpeg: imageData, width: width, height: height)

      guard let result = result else { return } // no change, skip

      var frameData: [String: Any] = [
        "timestamp": timestamp,
        "width": result.width,
        "height": result.height,
        "format": result.format,
        "data": result.data.base64EncodedString(),
      ]

      if result.type == .diff {
        frameData["type"] = "screen_diff"
        frameData["x"] = result.x
        frameData["y"] = result.y
      } else {
        frameData["type"] = "screen_snapshot"
        frameData["x"] = 0
        frameData["y"] = 0
      }

      self.onFrame(frameData)
    }
  }

  @objc private func appDidEnterBackground() {
    isPaused = true
  }

  @objc private func appWillEnterForeground() {
    if isRunning {
      isPaused = false
      frameDiffer.reset() // force full snapshot on resume
    }
  }

  @objc private func memoryWarning() {
    frameDiffer.reset()
  }

  private static func getKeyWindow() -> UIWindow? {
    if #available(iOS 15.0, *) {
      return UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap { $0.windows }
        .first { $0.isKeyWindow }
    } else {
      return UIApplication.shared.windows.first { $0.isKeyWindow }
    }
  }
}
