import Foundation

/// Keys for UserDefaults storage
private let visitorKey = "galacha_visitor"
private let sessionKey = "galacha_session"

/// Manages visitor and session IDs with persistence
public class SessionManager {
    private let sessionTimeoutMs: Int
    private var _visitorId: String
    private var _sessionId: String
    private var _lastActivity: Int64
    private var _userId: String?
    private var _userTraits: [String: Any]?
    private let defaults: UserDefaults
    private let queue = DispatchQueue(label: "com.galacha.session", qos: .utility)

    public init(sessionTimeoutMs: Int, defaults: UserDefaults = .standard) {
        self.sessionTimeoutMs = sessionTimeoutMs
        self.defaults = defaults
        self._visitorId = generateId()
        self._sessionId = generateId()
        self._lastActivity = now()

        loadFromStorage()
    }

    private func loadFromStorage() {
        // Load visitor ID
        if let visitorData = defaults.dictionary(forKey: visitorKey),
           let storedVisitorId = visitorData["visitorId"] as? String {
            _visitorId = storedVisitorId
            debugLog("Loaded visitor ID:", _visitorId)
        } else {
            debugLog("Created new visitor ID:", _visitorId)
            saveVisitor()
        }

        // Load session
        if let sessionData = defaults.dictionary(forKey: sessionKey),
           let storedSessionId = sessionData["sessionId"] as? String,
           let lastActivity = sessionData["lastActivity"] as? Int64 {
            let elapsed = now() - lastActivity
            if elapsed < Int64(sessionTimeoutMs) {
                _sessionId = storedSessionId
                _lastActivity = lastActivity
                debugLog("Loaded existing session:", _sessionId)
            } else {
                debugLog("Session expired, using new session")
                saveSession()
            }
        } else {
            debugLog("Created new session:", _sessionId)
            saveSession()
        }
    }

    private func saveVisitor() {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.defaults.set(["visitorId": self._visitorId], forKey: visitorKey)
        }
    }

    private func saveSession() {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.defaults.set([
                "sessionId": self._sessionId,
                "lastActivity": self._lastActivity
            ], forKey: sessionKey)
        }
    }

    /// Get visitor ID (long-lived, persists across sessions)
    public var visitorId: String {
        return _visitorId
    }

    /// Get session ID (rotates on inactivity)
    public var sessionId: String {
        touchSession()
        return _sessionId
    }

    /// Get user ID if identified
    public var userId: String? {
        return _userId
    }

    /// Get user traits if identified
    public var userTraits: [String: Any]? {
        return _userTraits
    }

    /// Check if user is identified
    public var isIdentified: Bool {
        return _userId != nil
    }

    /// Identify the user
    public func identify(_ userId: String, traits: [String: Any]? = nil) {
        _userId = userId
        if let traits = traits {
            if _userTraits != nil {
                for (key, value) in traits {
                    _userTraits![key] = value
                }
            } else {
                _userTraits = traits
            }
        }
        debugLog("User identified:", userId)
    }

    /// Touch session to update last activity and potentially rotate
    private func touchSession() {
        let elapsed = now() - _lastActivity

        if elapsed >= Int64(sessionTimeoutMs) {
            _sessionId = generateId()
            debugLog("Session rotated:", _sessionId)
        }

        _lastActivity = now()
        saveSession()
    }

    /// Force session rotation
    public func rotateSession() {
        _sessionId = generateId()
        _lastActivity = now()
        saveSession()
        debugLog("Session force rotated:", _sessionId)
    }

    /// Clear all stored data
    public func clear() {
        _visitorId = generateId()
        _sessionId = generateId()
        _userId = nil
        _userTraits = nil

        defaults.removeObject(forKey: visitorKey)
        defaults.removeObject(forKey: sessionKey)
        debugLog("Session data cleared")
    }
}
