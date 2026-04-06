import Foundation

// MARK: - Configuration

/// Configuration options for the Galacha SDK
public struct GalachaConfig {
    /// Required API key for authentication
    public let projectKey: String

    /// API endpoint URL (default: https://api.galacha.me)
    public let apiUrl: String

    /// Optional user identifier
    public let identifier: String?

    /// Optional user traits/properties
    public let traits: [String: Any]?

    /// Capture touch events (default: true)
    public let captureTouches: Bool

    /// Capture network requests (default: true)
    public let captureNetwork: Bool

    /// Capture errors (default: true)
    public let captureErrors: Bool

    /// Event flush interval in milliseconds (default: 5000)
    public let flushIntervalMs: Int

    /// Max events before flush (default: 50)
    public let flushMaxEvents: Int

    /// Session timeout in milliseconds (default: 1800000 / 30 minutes)
    public let sessionTimeoutMs: Int

    public init(
        projectKey: String,
        apiUrl: String = "https://api.galacha.me",
        identifier: String? = nil,
        traits: [String: Any]? = nil,
        captureTouches: Bool = true,
        captureNetwork: Bool = true,
        captureErrors: Bool = true,
        flushIntervalMs: Int = 5000,
        flushMaxEvents: Int = 50,
        sessionTimeoutMs: Int = 1800000
    ) {
        self.projectKey = projectKey
        self.apiUrl = apiUrl
        self.identifier = identifier
        self.traits = traits
        self.captureTouches = captureTouches
        self.captureNetwork = captureNetwork
        self.captureErrors = captureErrors
        self.flushIntervalMs = flushIntervalMs
        self.flushMaxEvents = flushMaxEvents
        self.sessionTimeoutMs = sessionTimeoutMs
    }
}

// MARK: - Event Types

/// Mobile event types
public enum MobileEventType: String, Codable {
    case appStateChange = "app_state_change"
    case appLaunch = "app_launch"
    case appCrash = "app_crash"
    case screenView = "screen_view"
    case navigationStateChange = "navigation_state"
    case touch = "touch"
    case gesture = "gesture"
    case deviceInfo = "device_info"
    case memoryWarning = "memory_warning"
    case identify = "identify"
    case networkRequest = "network_request"
    case jsError = "js_error"
    case custom = "custom"
    case sessionMeta = "session_meta"
}

// MARK: - Event Protocol

/// Base protocol for all events
public protocol GalachaEvent {
    var type: MobileEventType { get }
    var timestamp: Int64 { get }
    func toDict() -> [String: Any]
}

// MARK: - Event Implementations

/// App state change event
public struct AppStateChangeEvent: GalachaEvent {
    public let type = MobileEventType.appStateChange
    public let timestamp: Int64
    public let state: String
    public let previousState: String?

    public init(state: String, previousState: String? = nil, timestamp: Int64 = Date().millisecondsSince1970) {
        self.state = state
        self.previousState = previousState
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "state": state
        ]
        if let prev = previousState {
            dict["previousState"] = prev
        }
        return dict
    }
}

/// App launch event
public struct AppLaunchEvent: GalachaEvent {
    public let type = MobileEventType.appLaunch
    public let timestamp: Int64
    public let coldStart: Bool

    public init(coldStart: Bool, timestamp: Int64 = Date().millisecondsSince1970) {
        self.coldStart = coldStart
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        return [
            "type": type.rawValue,
            "timestamp": timestamp,
            "coldStart": coldStart
        ]
    }
}

/// Screen view event
public struct ScreenViewEvent: GalachaEvent {
    public let type = MobileEventType.screenView
    public let timestamp: Int64
    public let screenName: String
    public let params: [String: Any]?

    public init(screenName: String, params: [String: Any]? = nil, timestamp: Int64 = Date().millisecondsSince1970) {
        self.screenName = screenName
        self.params = params
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "screenName": screenName
        ]
        if let p = params {
            dict["params"] = p
        }
        return dict
    }
}

/// Touch event
public struct TouchEvent: GalachaEvent {
    public let type = MobileEventType.touch
    public let timestamp: Int64
    public let action: String
    public let x: Double
    public let y: Double
    public let target: String?

    public init(action: String, x: Double, y: Double, target: String? = nil, timestamp: Int64 = Date().millisecondsSince1970) {
        self.action = action
        self.x = x
        self.y = y
        self.target = target
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "action": action,
            "x": Int(x.rounded()),
            "y": Int(y.rounded())
        ]
        if let t = target {
            dict["target"] = t
        }
        return dict
    }
}

/// Gesture event
public struct GestureEventData: GalachaEvent {
    public let type = MobileEventType.gesture
    public let timestamp: Int64
    public let gesture: String
    public let direction: String?
    public let velocity: Double?
    public let scale: Double?

    public init(gesture: String, direction: String? = nil, velocity: Double? = nil, scale: Double? = nil, timestamp: Int64 = Date().millisecondsSince1970) {
        self.gesture = gesture
        self.direction = direction
        self.velocity = velocity
        self.scale = scale
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "gesture": gesture
        ]
        if let d = direction { dict["direction"] = d }
        if let v = velocity { dict["velocity"] = v }
        if let s = scale { dict["scale"] = s }
        return dict
    }
}

/// Device info event
public struct DeviceInfoEvent: GalachaEvent {
    public let type = MobileEventType.deviceInfo
    public let timestamp: Int64
    public let platform: String
    public let osVersion: String
    public let deviceModel: String
    public let appVersion: String?
    public let appBuild: String?
    public let screenWidth: Int
    public let screenHeight: Int
    public let screenScale: Double
    public let locale: String
    public let timezone: String

    public init(
        platform: String,
        osVersion: String,
        deviceModel: String,
        appVersion: String? = nil,
        appBuild: String? = nil,
        screenWidth: Int,
        screenHeight: Int,
        screenScale: Double,
        locale: String,
        timezone: String,
        timestamp: Int64 = Date().millisecondsSince1970
    ) {
        self.platform = platform
        self.osVersion = osVersion
        self.deviceModel = deviceModel
        self.appVersion = appVersion
        self.appBuild = appBuild
        self.screenWidth = screenWidth
        self.screenHeight = screenHeight
        self.screenScale = screenScale
        self.locale = locale
        self.timezone = timezone
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "platform": platform,
            "osVersion": osVersion,
            "deviceModel": deviceModel,
            "screenWidth": screenWidth,
            "screenHeight": screenHeight,
            "screenScale": screenScale,
            "locale": locale,
            "timezone": timezone
        ]
        if let v = appVersion { dict["appVersion"] = v }
        if let b = appBuild { dict["appBuild"] = b }
        return dict
    }
}

/// Network request event
public struct NetworkRequestEvent: GalachaEvent {
    public let type = MobileEventType.networkRequest
    public let timestamp: Int64
    public let method: String
    public let url: String
    public let status: Int
    public let duration: Int
    public let requestSize: Int?
    public let responseSize: Int?

    public init(
        method: String,
        url: String,
        status: Int,
        duration: Int,
        requestSize: Int? = nil,
        responseSize: Int? = nil,
        timestamp: Int64 = Date().millisecondsSince1970
    ) {
        self.method = method
        self.url = url
        self.status = status
        self.duration = duration
        self.requestSize = requestSize
        self.responseSize = responseSize
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "method": method,
            "url": url,
            "status": status,
            "duration": duration
        ]
        if let rs = requestSize { dict["requestSize"] = rs }
        if let rs = responseSize { dict["responseSize"] = rs }
        return dict
    }
}

/// Error event
public struct ErrorEventData: GalachaEvent {
    public let type = MobileEventType.jsError
    public let timestamp: Int64
    public let message: String
    public let source: String?
    public let stack: String?

    public init(message: String, source: String? = nil, stack: String? = nil, timestamp: Int64 = Date().millisecondsSince1970) {
        self.message = message
        self.source = source
        self.stack = stack
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "message": message
        ]
        if let s = source { dict["source"] = s }
        if let st = stack { dict["stack"] = st }
        return dict
    }
}

/// Identify event
public struct IdentifyEvent: GalachaEvent {
    public let type = MobileEventType.identify
    public let timestamp: Int64
    public let userId: String
    public let traits: [String: Any]?

    public init(userId: String, traits: [String: Any]? = nil, timestamp: Int64 = Date().millisecondsSince1970) {
        self.userId = userId
        self.traits = traits
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "userId": userId
        ]
        if let t = traits { dict["traits"] = t }
        return dict
    }
}

/// Custom event
public struct CustomEvent: GalachaEvent {
    public let type = MobileEventType.custom
    public let timestamp: Int64
    public let name: String
    public let properties: [String: Any]?

    public init(name: String, properties: [String: Any]? = nil, timestamp: Int64 = Date().millisecondsSince1970) {
        self.name = name
        self.properties = properties
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "type": type.rawValue,
            "timestamp": timestamp,
            "name": name
        ]
        if let p = properties { dict["properties"] = p }
        return dict
    }
}

/// Session meta event
public struct SessionMetaEvent: GalachaEvent {
    public let type = MobileEventType.sessionMeta
    public let timestamp: Int64
    public let device: DeviceInfoEvent

    public init(device: DeviceInfoEvent, timestamp: Int64 = Date().millisecondsSince1970) {
        self.device = device
        self.timestamp = timestamp
    }

    public func toDict() -> [String: Any] {
        return [
            "type": type.rawValue,
            "timestamp": timestamp,
            "device": device.toDict()
        ]
    }
}

// MARK: - Event Batch

/// Batch of events for transport
public struct EventBatch {
    public let visitorId: String
    public let sessionId: String
    public let events: [GalachaEvent]
    public let userIdentifier: String?
    public let userTraits: [String: Any]?
    public let platform = "swift"

    public init(
        visitorId: String,
        sessionId: String,
        events: [GalachaEvent],
        userIdentifier: String? = nil,
        userTraits: [String: Any]? = nil
    ) {
        self.visitorId = visitorId
        self.sessionId = sessionId
        self.events = events
        self.userIdentifier = userIdentifier
        self.userTraits = userTraits
    }

    public func toDict() -> [String: Any] {
        var dict: [String: Any] = [
            "visitor_id": visitorId,
            "session_id": sessionId,
            "events": events.map { $0.toDict() },
            "platform": platform
        ]
        if let ui = userIdentifier { dict["user_identifier"] = ui }
        if let ut = userTraits { dict["user_traits"] = ut }
        return dict
    }
}

// MARK: - Extensions

extension Date {
    var millisecondsSince1970: Int64 {
        return Int64((self.timeIntervalSince1970 * 1000).rounded())
    }
}
