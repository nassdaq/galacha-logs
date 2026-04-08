import UIKit

final class PrivacyMask {
  private var maskViewTags: Set<Int> = []
  private var maskTextInputs: Bool

  init(maskTextInputs: Bool) {
    self.maskTextInputs = maskTextInputs
  }

  func setMaskViewTags(_ tags: [Int]) {
    maskViewTags = Set(tags)
  }

  func addMaskViewTag(_ tag: Int) {
    maskViewTags.insert(tag)
  }

  func removeMaskViewTag(_ tag: Int) {
    maskViewTags.remove(tag)
  }

  /// Creates a transparent overlay view with opaque rects over sensitive content.
  /// Must be called on main thread.
  func createMaskOverlay(in window: UIWindow) -> UIView? {
    var rectsToMask: [CGRect] = []

    // Collect rects for tagged views
    for tag in maskViewTags {
      if let view = window.viewWithTag(tag) {
        let rect = view.convert(view.bounds, to: window)
        rectsToMask.append(rect)
      }
    }

    // Auto-mask text inputs
    if maskTextInputs {
      collectTextInputRects(in: window, window: window, rects: &rectsToMask)
    }

    guard !rectsToMask.isEmpty else { return nil }

    let overlay = UIView(frame: window.bounds)
    overlay.backgroundColor = .clear
    overlay.isUserInteractionEnabled = false
    overlay.tag = 99999 // avoid self-capture conflicts

    for rect in rectsToMask {
      let mask = UIView(frame: rect)
      mask.backgroundColor = UIColor(white: 0.5, alpha: 1.0)
      mask.layer.cornerRadius = 4
      overlay.addSubview(mask)
    }

    return overlay
  }

  private func collectTextInputRects(in view: UIView, window: UIWindow, rects: inout [CGRect]) {
    // Skip our own overlay
    if view.tag == 99999 { return }

    if view is UITextField || view is UITextView {
      let rect = view.convert(view.bounds, to: window)
      // Only mask if visible and non-zero size
      if !view.isHidden && view.alpha > 0 && rect.width > 0 && rect.height > 0 {
        rects.append(rect)
      }
    }
    for subview in view.subviews {
      collectTextInputRects(in: subview, window: window, rects: &rects)
    }
  }
}
