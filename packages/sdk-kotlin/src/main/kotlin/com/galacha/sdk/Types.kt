package com.galacha.sdk

import org.json.JSONArray
import org.json.JSONObject

/**
 * Configuration options for the Galacha SDK
 */
data class GalachaConfig(
    /** Required API key for authentication */
    val projectKey: String,
    /** API endpoint URL (default: https://api.galacha.me) */
    val apiUrl: String = "https://api.galacha.me",
    /** Optional user identifier */
    val identifier: String? = null,
    /** Optional user traits/properties */
    val traits: Map<String, Any>? = null,
    /** Capture touch events (default: true) */
    val captureTouches: Boolean = true,
    /** Capture network requests (default: true) */
    val captureNetwork: Boolean = true,
    /** Capture errors (default: true) */
    val captureErrors: Boolean = true,
    /** Event flush interval in milliseconds (default: 5000) */
    val flushIntervalMs: Long = 5000,
    /** Max events before flush (default: 50) */
    val flushMaxEvents: Int = 50,
    /** Session timeout in milliseconds (default: 1800000 / 30 minutes) */
    val sessionTimeoutMs: Long = 1800000
)

/**
 * Mobile event types
 */
enum class MobileEventType(val value: String) {
    APP_STATE_CHANGE("app_state_change"),
    APP_LAUNCH("app_launch"),
    APP_CRASH("app_crash"),
    SCREEN_VIEW("screen_view"),
    NAVIGATION_STATE_CHANGE("navigation_state"),
    TOUCH("touch"),
    GESTURE("gesture"),
    DEVICE_INFO("device_info"),
    MEMORY_WARNING("memory_warning"),
    IDENTIFY("identify"),
    NETWORK_REQUEST("network_request"),
    JS_ERROR("js_error"),
    CUSTOM("custom"),
    SESSION_META("session_meta")
}

/**
 * Base interface for all events
 */
interface GalachaEvent {
    val type: MobileEventType
    val timestamp: Long
    fun toJson(): JSONObject
}

/**
 * App state change event
 */
data class AppStateChangeEvent(
    val state: String,
    val previousState: String? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.APP_STATE_CHANGE

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("state", state)
        previousState?.let { put("previousState", it) }
    }
}

/**
 * App launch event
 */
data class AppLaunchEvent(
    val coldStart: Boolean,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.APP_LAUNCH

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("coldStart", coldStart)
    }
}

/**
 * Screen view event
 */
data class ScreenViewEvent(
    val screenName: String,
    val params: Map<String, Any>? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.SCREEN_VIEW

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("screenName", screenName)
        params?.let { put("params", JSONObject(it)) }
    }
}

/**
 * Touch event
 */
data class TouchEvent(
    val action: String,
    val x: Double,
    val y: Double,
    val target: String? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.TOUCH

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("action", action)
        put("x", x.toInt())
        put("y", y.toInt())
        target?.let { put("target", it) }
    }
}

/**
 * Gesture event
 */
data class GestureEvent(
    val gesture: String,
    val direction: String? = null,
    val velocity: Double? = null,
    val scale: Double? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.GESTURE

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("gesture", gesture)
        direction?.let { put("direction", it) }
        velocity?.let { put("velocity", it) }
        scale?.let { put("scale", it) }
    }
}

/**
 * Device info event
 */
data class DeviceInfoEvent(
    val platform: String,
    val osVersion: String,
    val deviceModel: String,
    val appVersion: String? = null,
    val appBuild: String? = null,
    val screenWidth: Int,
    val screenHeight: Int,
    val screenScale: Double,
    val locale: String,
    val timezone: String,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.DEVICE_INFO

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("platform", platform)
        put("osVersion", osVersion)
        put("deviceModel", deviceModel)
        appVersion?.let { put("appVersion", it) }
        appBuild?.let { put("appBuild", it) }
        put("screenWidth", screenWidth)
        put("screenHeight", screenHeight)
        put("screenScale", screenScale)
        put("locale", locale)
        put("timezone", timezone)
    }
}

/**
 * Network request event
 */
data class NetworkRequestEvent(
    val method: String,
    val url: String,
    val status: Int,
    val duration: Int,
    val requestSize: Int? = null,
    val responseSize: Int? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.NETWORK_REQUEST

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("method", method)
        put("url", url)
        put("status", status)
        put("duration", duration)
        requestSize?.let { put("requestSize", it) }
        responseSize?.let { put("responseSize", it) }
    }
}

/**
 * Error event
 */
data class ErrorEvent(
    val message: String,
    val source: String? = null,
    val stack: String? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.JS_ERROR

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("message", message)
        source?.let { put("source", it) }
        stack?.let { put("stack", it) }
    }
}

/**
 * Identify event
 */
data class IdentifyEvent(
    val userId: String,
    val traits: Map<String, Any>? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.IDENTIFY

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("userId", userId)
        traits?.let { put("traits", JSONObject(it)) }
    }
}

/**
 * Custom event
 */
data class CustomEvent(
    val name: String,
    val properties: Map<String, Any>? = null,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.CUSTOM

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("name", name)
        properties?.let { put("properties", mapToJson(it)) }
    }
}

/**
 * Session meta event
 */
data class SessionMetaEvent(
    val device: DeviceInfoEvent,
    override val timestamp: Long = System.currentTimeMillis()
) : GalachaEvent {
    override val type = MobileEventType.SESSION_META

    override fun toJson() = JSONObject().apply {
        put("type", type.value)
        put("timestamp", timestamp)
        put("device", device.toJson())
    }
}

/**
 * Event batch for transport
 */
data class EventBatch(
    val visitorId: String,
    val sessionId: String,
    val events: List<GalachaEvent>,
    val userIdentifier: String? = null,
    val userTraits: Map<String, Any>? = null,
    val platform: String = "kotlin"
) {
    fun toJson() = JSONObject().apply {
        put("visitor_id", visitorId)
        put("session_id", sessionId)
        put("events", JSONArray(events.map { it.toJson() }))
        userIdentifier?.let { put("user_identifier", it) }
        userTraits?.let { put("user_traits", JSONObject(it)) }
        put("platform", platform)
    }
}

/**
 * Convert a Map to JSONObject, handling nested structures
 */
internal fun mapToJson(map: Map<String, Any?>): JSONObject {
    val json = JSONObject()
    for ((key, value) in map) {
        when (value) {
            null -> json.put(key, JSONObject.NULL)
            is Map<*, *> -> json.put(key, mapToJson(value as Map<String, Any?>))
            is List<*> -> json.put(key, listToJson(value))
            else -> json.put(key, value)
        }
    }
    return json
}

/**
 * Convert a List to JSONArray, handling nested structures
 */
internal fun listToJson(list: List<*>): JSONArray {
    val array = JSONArray()
    for (item in list) {
        when (item) {
            null -> array.put(JSONObject.NULL)
            is Map<*, *> -> array.put(mapToJson(item as Map<String, Any?>))
            is List<*> -> array.put(listToJson(item))
            else -> array.put(item)
        }
    }
    return array
}
