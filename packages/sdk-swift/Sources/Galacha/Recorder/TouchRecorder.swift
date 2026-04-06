#if canImport(UIKit) && !os(watchOS)
import UIKit

/// Touch throttle interval (ms)
private let touchThrottleMs: Int64 = 50

/// Gesture detection thresholds
private let swipeThreshold: CGFloat = 50
private let swipeVelocityThreshold: CGFloat = 300
private let longPressThreshold: TimeInterval = 0.5

/// Records touch events from a UIWindow
public class TouchRecorder {
    private let buffer: EventBuffer
    private var lastMoveTime: Int64 = 0
    private var touchStartTime: Date?
    private var touchStartLocation: CGPoint?

    public init(buffer: EventBuffer) {
        self.buffer = buffer
    }

    /// Record a touch began event
    public func touchBegan(at point: CGPoint, in view: UIView? = nil) {
        touchStartTime = Date()
        touchStartLocation = point

        let event = TouchEvent(action: "press", x: Double(point.x), y: Double(point.y), target: view?.accessibilityIdentifier)
        buffer.push(event)
    }

    /// Record a touch moved event (throttled)
    public func touchMoved(to point: CGPoint) {
        let currentTime = now()
        guard currentTime - lastMoveTime >= touchThrottleMs else { return }
        lastMoveTime = currentTime

        let event = TouchEvent(action: "move", x: Double(point.x), y: Double(point.y))
        buffer.push(event)
    }

    /// Record a touch ended event
    public func touchEnded(at point: CGPoint) {
        let event = TouchEvent(action: "release", x: Double(point.x), y: Double(point.y))
        buffer.push(event)

        // Detect gestures
        detectGestures(endPoint: point)

        touchStartTime = nil
        touchStartLocation = nil
    }

    /// Record a touch cancelled event
    public func touchCancelled() {
        touchStartTime = nil
        touchStartLocation = nil
    }

    private func detectGestures(endPoint: CGPoint) {
        guard let startTime = touchStartTime,
              let startLocation = touchStartLocation else { return }

        let duration = Date().timeIntervalSince(startTime)
        let dx = endPoint.x - startLocation.x
        let dy = endPoint.y - startLocation.y
        let distance = sqrt(dx * dx + dy * dy)

        // Long press detection
        if duration >= longPressThreshold && distance < swipeThreshold {
            let event = TouchEvent(action: "long_press", x: Double(endPoint.x), y: Double(endPoint.y))
            buffer.push(event)
            return
        }

        // Swipe detection
        if distance >= swipeThreshold {
            let velocity = distance / CGFloat(duration)
            if velocity >= swipeVelocityThreshold {
                let direction = detectSwipeDirection(dx: dx, dy: dy)
                let gestureEvent = GestureEventData(gesture: "swipe", direction: direction, velocity: Double(velocity))
                buffer.push(gestureEvent)
            }
        }
    }

    private func detectSwipeDirection(dx: CGFloat, dy: CGFloat) -> String {
        if abs(dx) > abs(dy) {
            return dx > 0 ? "right" : "left"
        } else {
            return dy > 0 ? "down" : "up"
        }
    }
}

/// UIWindow subclass that automatically records touch events
public class GalachaTouchWindow: UIWindow {
    public var touchRecorder: TouchRecorder?

    public override func sendEvent(_ event: UIEvent) {
        if let recorder = touchRecorder, event.type == .touches {
            for touch in event.allTouches ?? [] {
                let location = touch.location(in: self)

                switch touch.phase {
                case .began:
                    recorder.touchBegan(at: location, in: touch.view)
                case .moved:
                    recorder.touchMoved(to: location)
                case .ended:
                    recorder.touchEnded(at: location)
                case .cancelled:
                    recorder.touchCancelled()
                default:
                    break
                }
            }
        }

        super.sendEvent(event)
    }
}
#endif
