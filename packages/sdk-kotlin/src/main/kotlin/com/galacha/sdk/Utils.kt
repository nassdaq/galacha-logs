package com.galacha.sdk

import android.util.Log
import java.util.UUID

private const val TAG = "Galacha"

/**
 * Maximum event name length
 */
internal const val MAX_EVENT_NAME_LENGTH = 200

/**
 * Maximum user ID length
 */
internal const val MAX_USER_ID_LENGTH = 256

/**
 * Generate a UUID v4
 */
fun generateId(): String = UUID.randomUUID().toString()

/**
 * Get current timestamp in milliseconds
 */
fun now(): Long = System.currentTimeMillis()

/**
 * Debug logging (only in debug builds)
 */
internal fun debugLog(message: String, vararg args: Any?) {
    if (BuildConfig.DEBUG) {
        val argsStr = args.filterNotNull().joinToString(" ")
        Log.d(TAG, "$message $argsStr")
    }
}

/**
 * Warning logging
 */
internal fun warnLog(message: String, vararg args: Any?) {
    val argsStr = args.filterNotNull().joinToString(" ")
    Log.w(TAG, "$message $argsStr")
}

/**
 * Validate and sanitize event name
 */
internal fun validateEventName(name: String?): String? {
    if (name.isNullOrEmpty()) return null
    return if (name.length > MAX_EVENT_NAME_LENGTH) name.take(MAX_EVENT_NAME_LENGTH) else name
}

/**
 * Truncate URL to prevent bloat
 */
internal fun truncateUrl(url: String, maxLength: Int = 2000): String {
    return if (url.length > maxLength) "${url.take(maxLength)}..." else url
}

/**
 * Sanitize properties to prevent issues
 */
internal fun sanitizeProperties(
    properties: Map<String, Any>?,
    maxDepth: Int = 5,
    maxSize: Int = 10000
): Map<String, Any>? {
    if (properties == null) return null

    return try {
        val sanitized = deepCopy(properties, maxDepth, 0)

        // Check size (rough estimate)
        val size = sanitized.toString().length
        if (size > maxSize) {
            warnLog("Properties exceed $maxSize bytes, truncating")
            mapOf("_truncated" to true, "_originalSize" to size)
        } else {
            sanitized
        }
    } catch (e: Exception) {
        mapOf("_error" to "Failed to sanitize properties")
    }
}

private fun deepCopy(source: Map<String, Any>, maxDepth: Int, currentDepth: Int): Map<String, Any> {
    if (currentDepth >= maxDepth) {
        return mapOf("_maxDepth" to true)
    }

    return source.mapValues { (_, value) ->
        when (value) {
            is Map<*, *> -> deepCopy(value as Map<String, Any>, maxDepth, currentDepth + 1)
            is List<*> -> copyList(value, maxDepth, currentDepth + 1)
            is String, is Number, is Boolean -> value
            else -> value.toString()
        }
    }
}

private fun copyList(source: List<*>, maxDepth: Int, currentDepth: Int): List<Any?> {
    if (currentDepth >= maxDepth) {
        return listOf("[max depth]")
    }

    return source.map { value ->
        when (value) {
            is Map<*, *> -> deepCopy(value as Map<String, Any>, maxDepth, currentDepth + 1)
            is List<*> -> copyList(value, maxDepth, currentDepth + 1)
            is String, is Number, is Boolean, null -> value
            else -> value.toString()
        }
    }
}
