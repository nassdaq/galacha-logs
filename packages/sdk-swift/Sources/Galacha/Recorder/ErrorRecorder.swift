import Foundation

/// Records errors and exceptions
public class ErrorRecorder {
    private let buffer: EventBuffer
    private var started = false
    private var previousExceptionHandler: (@convention(c) (NSException) -> Void)?

    public init(buffer: EventBuffer) {
        self.buffer = buffer
    }

    /// Start recording errors
    public func start() {
        guard !started else { return }

        // Capture uncaught exceptions
        previousExceptionHandler = NSGetUncaughtExceptionHandler()
        NSSetUncaughtExceptionHandler { exception in
            ErrorRecorder.handleException(exception)
        }

        started = true
        debugLog("Error recorder started")
    }

    /// Stop recording errors
    public func stop() {
        guard started else { return }

        if let handler = previousExceptionHandler {
            NSSetUncaughtExceptionHandler(handler)
        } else {
            NSSetUncaughtExceptionHandler(nil)
        }

        started = false
        debugLog("Error recorder stopped")
    }

    /// Record an error manually
    public func recordError(_ error: Error, file: String = #file, line: Int = #line) {
        let event = ErrorEventData(
            message: error.localizedDescription,
            source: "\(file):\(line)",
            stack: Thread.callStackSymbols.joined(separator: "\n")
        )
        buffer.push(event)
        debugLog("Error recorded:", error.localizedDescription)
    }

    /// Record an NSException
    public func recordException(_ exception: NSException) {
        let event = ErrorEventData(
            message: exception.reason ?? exception.name.rawValue,
            source: exception.name.rawValue,
            stack: exception.callStackSymbols.joined(separator: "\n")
        )
        buffer.push(event)
        debugLog("Exception recorded:", exception.name.rawValue)
    }

    private static var sharedBuffer: EventBuffer?

    internal static func setSharedBuffer(_ buffer: EventBuffer) {
        sharedBuffer = buffer
    }

    private static func handleException(_ exception: NSException) {
        guard let buffer = sharedBuffer else { return }

        let event = ErrorEventData(
            message: exception.reason ?? exception.name.rawValue,
            source: exception.name.rawValue,
            stack: exception.callStackSymbols.joined(separator: "\n")
        )
        buffer.push(event)

        // Flush immediately
        buffer.flushImmediate { _ in }
    }

    deinit {
        stop()
    }
}
