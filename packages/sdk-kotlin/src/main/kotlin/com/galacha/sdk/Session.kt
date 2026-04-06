package com.galacha.sdk

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

private const val PREFS_NAME = "galacha_prefs"
private const val VISITOR_KEY = "galacha_visitor"
private const val SESSION_KEY = "galacha_session"

/**
 * Manages visitor and session IDs with persistence
 */
class SessionManager(
    context: Context,
    private val sessionTimeoutMs: Long
) {
    private val prefs: SharedPreferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private var _visitorId: String = generateId()
    private var _sessionId: String = generateId()
    private var _lastActivity: Long = now()
    private var _userId: String? = null
    private var _userTraits: MutableMap<String, Any>? = null

    init {
        loadFromStorage()
    }

    private fun loadFromStorage() {
        // Load visitor ID
        prefs.getString(VISITOR_KEY, null)?.let { data ->
            try {
                val json = JSONObject(data)
                json.optString("visitorId", null)?.let { storedVisitorId ->
                    _visitorId = storedVisitorId
                    debugLog("Loaded visitor ID:", _visitorId)
                }
            } catch (e: Exception) {
                debugLog("Failed to load visitor ID, using generated ID")
                saveVisitor()
            }
        } ?: run {
            debugLog("Created new visitor ID:", _visitorId)
            saveVisitor()
        }

        // Load session
        prefs.getString(SESSION_KEY, null)?.let { data ->
            try {
                val json = JSONObject(data)
                val storedSessionId = json.optString("sessionId", null)
                val lastActivity = json.optLong("lastActivity", 0)

                if (storedSessionId != null && lastActivity > 0) {
                    val elapsed = now() - lastActivity
                    if (elapsed < sessionTimeoutMs) {
                        _sessionId = storedSessionId
                        _lastActivity = lastActivity
                        debugLog("Loaded existing session:", _sessionId)
                    } else {
                        debugLog("Session expired, using new session")
                        saveSession()
                    }
                }
            } catch (e: Exception) {
                debugLog("Failed to load session, using generated ID")
                saveSession()
            }
        } ?: run {
            debugLog("Created new session:", _sessionId)
            saveSession()
        }
    }

    private fun saveVisitor() {
        val json = JSONObject().apply {
            put("visitorId", _visitorId)
        }
        prefs.edit().putString(VISITOR_KEY, json.toString()).apply()
    }

    private fun saveSession() {
        val json = JSONObject().apply {
            put("sessionId", _sessionId)
            put("lastActivity", _lastActivity)
        }
        prefs.edit().putString(SESSION_KEY, json.toString()).apply()
    }

    /**
     * Get visitor ID (long-lived, persists across sessions)
     */
    val visitorId: String
        get() = _visitorId

    /**
     * Get session ID (rotates on inactivity)
     */
    val sessionId: String
        get() {
            touchSession()
            return _sessionId
        }

    /**
     * Get user ID if identified
     */
    val userId: String?
        get() = _userId

    /**
     * Get user traits if identified
     */
    val userTraits: Map<String, Any>?
        get() = _userTraits

    /**
     * Check if user is identified
     */
    val isIdentified: Boolean
        get() = _userId != null

    /**
     * Identify the user
     */
    fun identify(userId: String, traits: Map<String, Any>? = null) {
        _userId = userId
        if (traits != null) {
            if (_userTraits != null) {
                _userTraits!!.putAll(traits)
            } else {
                _userTraits = traits.toMutableMap()
            }
        }
        debugLog("User identified:", userId)
    }

    /**
     * Touch session to update last activity and potentially rotate
     */
    private fun touchSession() {
        val elapsed = now() - _lastActivity

        if (elapsed >= sessionTimeoutMs) {
            _sessionId = generateId()
            debugLog("Session rotated:", _sessionId)
        }

        _lastActivity = now()
        saveSession()
    }

    /**
     * Force session rotation
     */
    fun rotateSession() {
        _sessionId = generateId()
        _lastActivity = now()
        saveSession()
        debugLog("Session force rotated:", _sessionId)
    }

    /**
     * Clear all stored data
     */
    fun clear() {
        _visitorId = generateId()
        _sessionId = generateId()
        _userId = null
        _userTraits = null

        prefs.edit()
            .remove(VISITOR_KEY)
            .remove(SESSION_KEY)
            .apply()
        debugLog("Session data cleared")
    }
}
