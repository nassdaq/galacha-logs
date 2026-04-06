import Foundation
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// Main Galacha SDK class
public class Galacha {
    /// Shared instance
    public static let shared = Galacha()

    private var config: GalachaConfig?
    private var session: SessionManager?
    private var transport: Transport?
    private var buffer: EventBuffer?
    private var lifecycleRecorder: LifecycleRecorder?
    private var errorRecorder: ErrorRecorder?
    private var touchRecorder: TouchRecorder?
    private var isInitialized = false

    private init() {}

    // MARK: - Public API

    /// Check if SDK is initialized
    public var initialized: Bool {
        return isInitialized
    }

    /// Initialize the Galacha SDK
    public static func initialize(config: GalachaConfig) {
        shared.initializeInternal(config: config)
    }

    /// Identify the current user
    /// - Parameters:
    ///   - userId: Unique user identifier (max 256 characters)
    ///   - traits: Optional user properties
    public static func identify(_ userId: String, traits: [String: Any]? = nil) {
        guard shared.isInitialized, let session = shared.session else {
            warnLog("SDK not initialized. Call initialize() first.")
            return
        }

        guard !userId.isEmpty else {
            warnLog("identify() requires a non-empty userId")
            return
        }

        let validUserId = userId.count > maxUserIdLength ? String(userId.prefix(maxUserIdLength)) : userId

        session.identify(validUserId, traits: traits)
        shared.emitIdentifyEvent(userId: validUserId, traits: traits)
    }

    /// Track a custom event
    /// - Parameters:
    ///   - name: Event name (max 200 characters)
    ///   - properties: Optional event properties (JSON-serializable)
    public static func track(_ name: String, properties: [String: Any]? = nil) {
        guard shared.isInitialized, let buffer = shared.buffer else {
            warnLog("SDK not initialized. Call initialize() first.")
            return
        }

        guard let validName = validateEventName(name) else {
            warnLog("track() requires a non-empty string name")
            return
        }

        let sanitized = sanitizeProperties(properties)
        let event = CustomEvent(name: validName, properties: sanitized)
        buffer.push(event)
        debugLog("Custom event tracked:", validName)
    }

    /// Manually track a screen view
    /// - Parameters:
    ///   - screenName: Name of the screen
    ///   - params: Optional screen parameters
    public static func screen(_ screenName: String, params: [String: Any]? = nil) {
        guard shared.isInitialized, let buffer = shared.buffer else {
            warnLog("SDK not initialized. Call initialize() first.")
            return
        }

        guard !screenName.isEmpty else {
            warnLog("screen() requires a non-empty screenName")
            return
        }

        let event = ScreenViewEvent(screenName: screenName, params: params)
        buffer.push(event)
        debugLog("Screen view:", screenName)
    }

    /// Flush events immediately
    public static func flush(completion: ((Bool) -> Void)? = nil) {
        guard let buffer = shared.buffer else {
            warnLog("SDK not initialized. Call initialize() first.")
            completion?(false)
            return
        }

        buffer.flushImmediate { success in
            debugLog("Manual flush completed:", success)
            completion?(success)
        }
    }

    /// Stop the SDK and cleanup
    public static func stop() {
        shared.stopInternal()
    }

    /// Get current session ID
    public static var sessionId: String? {
        return shared.session?.sessionId
    }

    /// Get current visitor ID
    public static var visitorId: String? {
        return shared.session?.visitorId
    }

    /// Get the event buffer (for advanced usage)
    public static var eventBuffer: EventBuffer? {
        return shared.buffer
    }

    /// Record an error manually
    public static func recordError(_ error: Error, file: String = #file, line: Int = #line) {
        shared.errorRecorder?.recordError(error, file: file, line: line)
    }

    /// Generate a unique ID
    public static func generateId() -> String {
        return Galacha_SDK.generateId()
    }

    #if canImport(UIKit) && !os(watchOS)
    /// Get touch recorder for manual integration
    public static var touchRecorder: TouchRecorder? {
        return shared.touchRecorder
    }
    #endif

    // MARK: - Internal

    private func initializeInternal(config: GalachaConfig) {
        guard !isInitialized else {
            // Already initialized, just update identifier if provided
            if let identifier = config.identifier {
                session?.identify(identifier, traits: config.traits)
                emitIdentifyEvent(userId: identifier, traits: config.traits)
            }
            return
        }

        self.config = config
        debugLog("Initializing with config:", config.projectKey)

        // Initialize session
        session = SessionManager(sessionTimeoutMs: config.sessionTimeoutMs)

        // Initialize transport
        transport = Transport(apiUrl: config.apiUrl, projectKey: config.projectKey)

        // Initialize buffer
        buffer = EventBuffer(config: config, session: session!, transport: transport!)

        // Emit session meta event
        let deviceInfo = getDeviceInfo()
        let metaEvent = SessionMetaEvent(device: deviceInfo)
        buffer?.push(metaEvent)

        // Emit app launch event
        let launchEvent = AppLaunchEvent(coldStart: true)
        buffer?.push(launchEvent)

        // Handle initial identification
        if let identifier = config.identifier {
            session?.identify(identifier, traits: config.traits)
            emitIdentifyEvent(userId: identifier, traits: config.traits)
        }

        // Start recorders
        lifecycleRecorder = LifecycleRecorder(buffer: buffer!)
        lifecycleRecorder?.start()

        if config.captureErrors {
            errorRecorder = ErrorRecorder(buffer: buffer!)
            errorRecorder?.start()
            ErrorRecorder.setSharedBuffer(buffer!)
        }

        #if canImport(UIKit) && !os(watchOS)
        if config.captureTouches {
            touchRecorder = TouchRecorder(buffer: buffer!)
        }
        #endif

        if config.captureNetwork {
            GalachaURLProtocol.configure(buffer: buffer!, apiUrl: config.apiUrl)
            // Note: User needs to register the protocol manually or use a custom URLSession
        }

        // Start buffer
        buffer?.start()

        isInitialized = true
        debugLog("SDK initialized successfully")
    }

    private func stopInternal() {
        guard isInitialized else { return }

        debugLog("Stopping SDK...")

        // Flush remaining events
        buffer?.flushImmediate { _ in }
        buffer?.stop()

        // Stop recorders
        lifecycleRecorder?.stop()
        errorRecorder?.stop()

        isInitialized = false
        debugLog("SDK stopped")
    }

    private func emitIdentifyEvent(userId: String, traits: [String: Any]?) {
        let event = IdentifyEvent(userId: userId, traits: traits)
        buffer?.push(event)
        debugLog("Identify event emitted:", userId)
    }

    private func getDeviceInfo() -> DeviceInfoEvent {
        var platform = "unknown"
        var osVersion = "unknown"
        var deviceModel = "unknown"
        var screenWidth = 0
        var screenHeight = 0
        var screenScale = 1.0

        #if os(iOS) || os(tvOS)
        platform = "ios"
        osVersion = UIDevice.current.systemVersion
        deviceModel = UIDevice.current.model

        let screen = UIScreen.main
        screenWidth = Int(screen.bounds.width)
        screenHeight = Int(screen.bounds.height)
        screenScale = Double(screen.scale)
        #elseif os(macOS)
        platform = "macos"
        osVersion = ProcessInfo.processInfo.operatingSystemVersionString
        deviceModel = "Mac"

        if let screen = NSScreen.main {
            screenWidth = Int(screen.frame.width)
            screenHeight = Int(screen.frame.height)
            screenScale = Double(screen.backingScaleFactor)
        }
        #elseif os(watchOS)
        platform = "watchos"
        osVersion = ProcessInfo.processInfo.operatingSystemVersionString
        deviceModel = "Apple Watch"
        #endif

        let locale = Locale.current.identifier
        let timezone = TimeZone.current.identifier

        // Get app version
        let appVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
        let appBuild = Bundle.main.infoDictionary?["CFBundleVersion"] as? String

        return DeviceInfoEvent(
            platform: platform,
            osVersion: osVersion,
            deviceModel: deviceModel,
            appVersion: appVersion,
            appBuild: appBuild,
            screenWidth: screenWidth,
            screenHeight: screenHeight,
            screenScale: screenScale,
            locale: locale,
            timezone: timezone
        )
    }
}
