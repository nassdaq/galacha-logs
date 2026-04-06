#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif
import Foundation

/// Records app lifecycle changes
public class LifecycleRecorder {
    private let buffer: EventBuffer
    private var previousState: String = "active"
    private var started = false

    public init(buffer: EventBuffer) {
        self.buffer = buffer
    }

    /// Start recording lifecycle events
    public func start() {
        guard !started else { return }

        #if canImport(UIKit) && !os(watchOS)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appWillResignActive),
            name: UIApplication.willResignActiveNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appDidEnterBackground),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appWillTerminate),
            name: UIApplication.willTerminateNotification,
            object: nil
        )
        #elseif canImport(AppKit)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appDidBecomeActive),
            name: NSApplication.didBecomeActiveNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appWillResignActive),
            name: NSApplication.willResignActiveNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appWillTerminate),
            name: NSApplication.willTerminateNotification,
            object: nil
        )
        #endif

        started = true
        debugLog("Lifecycle recorder started")
    }

    /// Stop recording lifecycle events
    public func stop() {
        guard started else { return }

        NotificationCenter.default.removeObserver(self)
        started = false
        debugLog("Lifecycle recorder stopped")
    }

    @objc private func appDidBecomeActive() {
        recordStateChange("active")
    }

    @objc private func appWillResignActive() {
        recordStateChange("inactive")
    }

    #if canImport(UIKit)
    @objc private func appDidEnterBackground() {
        recordStateChange("background")
        // Flush when going to background
        debugLog("App going to background, flushing events")
        buffer.flushImmediate { _ in }
    }

    @objc private func appWillEnterForeground() {
        recordStateChange("foreground")
    }
    #endif

    @objc private func appWillTerminate() {
        recordStateChange("terminating")
        buffer.flushImmediate { _ in }
    }

    private func recordStateChange(_ newState: String) {
        debugLog("App state changed:", previousState, "->", newState)

        let event = AppStateChangeEvent(state: newState, previousState: previousState)
        buffer.push(event)

        previousState = newState
    }

    deinit {
        stop()
    }
}
