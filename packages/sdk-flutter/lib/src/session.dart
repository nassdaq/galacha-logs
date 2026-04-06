/// Galacha Flutter SDK - Session Management
/// Uses SharedPreferences for persistent storage

import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import 'utils.dart';

const _visitorKey = 'galacha_visitor';
const _sessionKey = 'galacha_session';

/// Manages visitor and session IDs with persistence
class SessionManager {
  final int sessionTimeoutMs;
  String _visitorId;
  String _sessionId;
  int _lastActivity;
  String? _userId;
  Map<String, dynamic>? _userTraits;
  bool _initialized = false;
  SharedPreferences? _prefs;

  SessionManager({required this.sessionTimeoutMs})
      : _visitorId = generateId(),
        _sessionId = generateId(),
        _lastActivity = now();

  /// Initialize session manager by loading from storage
  Future<void> initialize() async {
    if (_initialized) return;

    try {
      _prefs = await SharedPreferences.getInstance();
      await _loadFromStorage();
    } catch (e) {
      debugLog('Failed to initialize SharedPreferences:', e);
    }

    _initialized = true;
  }

  Future<void> _loadFromStorage() async {
    if (_prefs == null) return;

    // Load visitor ID
    try {
      final visitorData = _prefs!.getString(_visitorKey);
      if (visitorData != null) {
        final parsed = jsonDecode(visitorData) as Map<String, dynamic>;
        final storedVisitorId = parsed['visitorId'] as String?;
        if (storedVisitorId != null) {
          _visitorId = storedVisitorId;
          debugLog('Loaded visitor ID:', _visitorId);
        }
      } else {
        debugLog('Created new visitor ID:', _visitorId);
        await _saveVisitor();
      }
    } catch (e) {
      debugLog('Failed to load visitor ID, using generated ID');
      await _saveVisitor();
    }

    // Load session
    try {
      final sessionData = _prefs!.getString(_sessionKey);
      if (sessionData != null) {
        final parsed = jsonDecode(sessionData) as Map<String, dynamic>;
        final storedSessionId = parsed['sessionId'] as String?;
        final lastActivity = parsed['lastActivity'] as int?;

        if (storedSessionId != null && lastActivity != null) {
          final elapsed = now() - lastActivity;
          if (elapsed < sessionTimeoutMs) {
            _sessionId = storedSessionId;
            _lastActivity = lastActivity;
            debugLog('Loaded existing session:', _sessionId);
          } else {
            debugLog('Session expired, using new session');
            await _saveSession();
          }
        }
      } else {
        debugLog('Created new session:', _sessionId);
        await _saveSession();
      }
    } catch (e) {
      debugLog('Failed to load session, using generated ID');
      await _saveSession();
    }
  }

  Future<void> _saveVisitor() async {
    if (_prefs == null) return;
    try {
      await _prefs!.setString(
        _visitorKey,
        jsonEncode({'visitorId': _visitorId}),
      );
    } catch (e) {
      debugLog('Failed to save visitor ID');
    }
  }

  Future<void> _saveSession() async {
    if (_prefs == null) return;
    try {
      await _prefs!.setString(
        _sessionKey,
        jsonEncode({
          'sessionId': _sessionId,
          'lastActivity': _lastActivity,
        }),
      );
    } catch (e) {
      debugLog('Failed to save session');
    }
  }

  /// Get visitor ID (long-lived, persists across sessions)
  String get visitorId => _visitorId;

  /// Get session ID (rotates on inactivity)
  String get sessionId {
    _touchSession();
    return _sessionId;
  }

  /// Get user ID if identified
  String? get userId => _userId;

  /// Get user traits if identified
  Map<String, dynamic>? get userTraits => _userTraits;

  /// Check if user is identified
  bool get isIdentified => _userId != null;

  /// Check if session manager is initialized
  bool get isInitialized => _initialized;

  /// Identify the user
  void identify(String userId, [Map<String, dynamic>? traits]) {
    _userId = userId;
    if (traits != null) {
      _userTraits = {...?_userTraits, ...traits};
    }
    debugLog('User identified:', userId);
  }

  /// Touch session to update last activity and potentially rotate
  void _touchSession() {
    final elapsed = now() - _lastActivity;

    if (elapsed >= sessionTimeoutMs) {
      _sessionId = generateId();
      debugLog('Session rotated:', _sessionId);
    }

    _lastActivity = now();
    // Save asynchronously
    _saveSession();
  }

  /// Force session rotation
  Future<void> rotateSession() async {
    _sessionId = generateId();
    _lastActivity = now();
    await _saveSession();
    debugLog('Session force rotated:', _sessionId);
  }

  /// Clear all stored data
  Future<void> clear() async {
    _visitorId = generateId();
    _sessionId = generateId();
    _userId = null;
    _userTraits = null;
    _initialized = false;

    if (_prefs != null) {
      try {
        await _prefs!.remove(_visitorKey);
        await _prefs!.remove(_sessionKey);
        debugLog('Session data cleared');
      } catch (e) {
        debugLog('Failed to clear session data');
      }
    }
  }
}
