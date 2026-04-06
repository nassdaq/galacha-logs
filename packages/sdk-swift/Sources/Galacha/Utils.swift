import Foundation

// MARK: - ID Generation

/// Generate a UUID v4
public func generateId() -> String {
    return UUID().uuidString.lowercased()
}

/// Get current timestamp in milliseconds
public func now() -> Int64 {
    return Date().millisecondsSince1970
}

// MARK: - Logging

/// Debug logging (only in debug builds)
func debugLog(_ message: String, _ args: Any?...) {
    #if DEBUG
    let argsStr = args.compactMap { $0 }.map { String(describing: $0) }.joined(separator: " ")
    print("[Galacha] \(message) \(argsStr)")
    #endif
}

/// Warning logging
func warnLog(_ message: String, _ args: Any?...) {
    let argsStr = args.compactMap { $0 }.map { String(describing: $0) }.joined(separator: " ")
    print("[Galacha] WARNING: \(message) \(argsStr)")
}

// MARK: - Validation

/// Maximum event name length
let maxEventNameLength = 200

/// Maximum user ID length
let maxUserIdLength = 256

/// Validate and sanitize event name
func validateEventName(_ name: String?) -> String? {
    guard let name = name, !name.isEmpty else {
        return nil
    }
    return name.count > maxEventNameLength ? String(name.prefix(maxEventNameLength)) : name
}

/// Truncate URL to prevent bloat
func truncateUrl(_ url: String, maxLength: Int = 2000) -> String {
    return url.count > maxLength ? String(url.prefix(maxLength)) + "..." : url
}

/// Sanitize properties to prevent issues
func sanitizeProperties(_ properties: [String: Any]?, maxDepth: Int = 5, maxSize: Int = 10000) -> [String: Any]? {
    guard let properties = properties else { return nil }

    do {
        let sanitized = deepCopy(properties, maxDepth: maxDepth, currentDepth: 0)

        // Check size
        if let data = try? JSONSerialization.data(withJSONObject: sanitized) {
            if data.count > maxSize {
                warnLog("Properties exceed \(maxSize) bytes, truncating")
                return ["_truncated": true, "_originalSize": data.count]
            }
        }

        return sanitized
    } catch {
        return ["_error": "Failed to sanitize properties"]
    }
}

private func deepCopy(_ source: [String: Any], maxDepth: Int, currentDepth: Int) -> [String: Any] {
    if currentDepth >= maxDepth {
        return ["_maxDepth": true]
    }

    var result = [String: Any]()
    for (key, value) in source {
        if let dict = value as? [String: Any] {
            result[key] = deepCopy(dict, maxDepth: maxDepth, currentDepth: currentDepth + 1)
        } else if let array = value as? [Any] {
            result[key] = copyArray(array, maxDepth: maxDepth, currentDepth: currentDepth + 1)
        } else if JSONSerialization.isValidJSONObject([key: value]) {
            result[key] = value
        } else {
            result[key] = String(describing: value)
        }
    }
    return result
}

private func copyArray(_ source: [Any], maxDepth: Int, currentDepth: Int) -> [Any] {
    if currentDepth >= maxDepth {
        return ["[max depth]"]
    }

    return source.map { value in
        if let dict = value as? [String: Any] {
            return deepCopy(dict, maxDepth: maxDepth, currentDepth: currentDepth + 1)
        } else if let array = value as? [Any] {
            return copyArray(array, maxDepth: maxDepth, currentDepth: currentDepth + 1)
        } else if JSONSerialization.isValidJSONObject([value]) {
            return value
        } else {
            return String(describing: value)
        }
    }
}
