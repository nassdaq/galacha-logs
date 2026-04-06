/// Galacha Flutter SDK - Main Entry Point
/// Session recording and analytics for Flutter apps

import 'dart:io';
import 'dart:ui';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'types.dart';
import 'session.dart';
import 'transport.dart';
import 'buffer.dart';
import 'utils.dart';
import 'recorder/lifecycle.dart';
import 'recorder/errors.dart';
import 'recorder/navigation.dart';
import 'recorder/network.dart';

/// Constants
const _maxEventNameLength = 200;
const _maxUserIdLength = 256;

/// Main Galacha SDK class
class Galacha {
  static Galacha? _instance;
  static bool _isInitialized = false;

  late final GalachaConfig _config;
  late final SessionManager _session;
  late final Transport _transport;
  late final EventBuffer _buffer;
  LifecycleRecorder? _lifecycleRecorder;
  ErrorRecorder? _errorRecorder;
  final List<VoidCallback> _teardownFns = [];

  Galacha._();

  /// Get the singleton instance
  static Galacha get instance {
    _instance ??= Galacha._();
    return _instance!;
  }

  /// Check if SDK is initialized
  static bool get isInitialized => _isInitialized;

  /// Initialize the Galacha SDK
  ///
  /// Must be called after [WidgetsFlutterBinding.ensureInitialized()]
  static Future<void> init(GalachaConfig config) async {
    if (_isInitialized) {
      // Already initialized, just update identifier if provided
      if (config.identifier != null) {
        instance._session.identify(config.identifier!, config.traits);
        instance._emitIdentifyEvent(config.identifier!, config.traits);
      }
      return;
    }

    // Ensure Flutter binding is initialized
    WidgetsFlutterBinding.ensureInitialized();

    final sdk = instance;
    sdk._config = config;

    debugLog('Initializing with config:', config.projectKey);

    // Initialize session manager
    sdk._session = SessionManager(sessionTimeoutMs: config.sessionTimeoutMs);
    await sdk._session.initialize();

    // Initialize transport
    sdk._transport = Transport(
      apiUrl: config.apiUrl,
      projectKey: config.projectKey,
    );

    // Initialize buffer
    sdk._buffer = EventBuffer(
      config: config,
      session: sdk._session,
      transport: sdk._transport,
    );

    // Emit session meta event with device info
    final deviceInfo = sdk._getDeviceInfo();
    final metaEvent = SessionMetaEvent(device: deviceInfo);
    sdk._buffer.push(metaEvent);

    // Emit app launch event
    final launchEvent = AppLaunchEvent(coldStart: true);
    sdk._buffer.push(launchEvent);

    // Handle initial identification
    if (config.identifier != null) {
      sdk._session.identify(config.identifier!, config.traits);
      sdk._emitIdentifyEvent(config.identifier!, config.traits);
    }

    // Start recorders
    // Lifecycle recorder
    sdk._lifecycleRecorder = LifecycleRecorder(buffer: sdk._buffer);
    sdk._lifecycleRecorder!.start();
    sdk._teardownFns.add(() => sdk._lifecycleRecorder?.stop());

    // Error recorder
    if (config.captureErrors) {
      sdk._errorRecorder = ErrorRecorder(buffer: sdk._buffer);
      sdk._errorRecorder!.start();
      sdk._teardownFns.add(() => sdk._errorRecorder?.stop());
    }

    // Start buffer flush timer
    sdk._buffer.start();

    _isInitialized = true;
    debugLog('SDK initialized successfully');
  }

  /// Get device information
  DeviceInfoEvent _getDeviceInfo() {
    final window = PlatformDispatcher.instance.views.first;
    final size = window.physicalSize / window.devicePixelRatio;

    String platform = 'unknown';
    String osVersion = 'unknown';
    String deviceModel = 'unknown';

    if (Platform.isIOS) {
      platform = 'ios';
      osVersion = Platform.operatingSystemVersion;
      deviceModel = 'iOS Device';
    } else if (Platform.isAndroid) {
      platform = 'android';
      osVersion = Platform.operatingSystemVersion;
      deviceModel = 'Android Device';
    } else if (Platform.isMacOS) {
      platform = 'macos';
      osVersion = Platform.operatingSystemVersion;
    } else if (Platform.isWindows) {
      platform = 'windows';
      osVersion = Platform.operatingSystemVersion;
    } else if (Platform.isLinux) {
      platform = 'linux';
      osVersion = Platform.operatingSystemVersion;
    }

    final locale = PlatformDispatcher.instance.locale.toString();
    final timezone = DateTime.now().timeZoneName;

    return DeviceInfoEvent(
      platform: platform,
      osVersion: osVersion,
      deviceModel: deviceModel,
      screenWidth: size.width.round(),
      screenHeight: size.height.round(),
      screenScale: window.devicePixelRatio,
      locale: locale,
      timezone: timezone,
    );
  }

  void _emitIdentifyEvent(String userId, Map<String, dynamic>? traits) {
    final event = IdentifyEvent(userId: userId, traits: traits);
    _buffer.push(event);
    debugLog('Identify event emitted:', userId);
  }

  /// Identify the current user
  ///
  /// [userId] - Unique user identifier (max 256 characters)
  /// [traits] - Optional user properties
  static void identify(String userId, [Map<String, dynamic>? traits]) {
    if (!_isInitialized) {
      warnLog('SDK not initialized. Call init() first.');
      return;
    }

    // Validate userId
    if (userId.isEmpty) {
      warnLog('identify() requires a non-empty userId');
      return;
    }

    final validUserId = userId.length > _maxUserIdLength
        ? userId.substring(0, _maxUserIdLength)
        : userId;

    instance._session.identify(validUserId, traits);
    instance._emitIdentifyEvent(validUserId, traits);
  }

  /// Track a custom event
  ///
  /// [name] - Event name (max 200 characters)
  /// [properties] - Optional event properties (JSON-serializable)
  ///
  /// Example:
  /// ```dart
  /// Galacha.track('purchase', {'productId': 'abc', 'amount': 99.99});
  /// ```
  static void track(String name, [Map<String, dynamic>? properties]) {
    if (!_isInitialized) {
      warnLog('SDK not initialized. Call init() first.');
      return;
    }

    // Validate event name
    final validName = validateEventName(name, maxLength: _maxEventNameLength);
    if (validName == null) {
      warnLog('track() requires a non-empty string name');
      return;
    }

    // Sanitize properties
    final sanitized = sanitizeProperties(properties);

    final event = CustomEvent(name: validName, properties: sanitized);
    instance._buffer.push(event);
    debugLog('Custom event tracked:', validName);
  }

  /// Manually track a screen view
  ///
  /// Use this if not using [GalachaNavigatorObserver]
  static void screen(String screenName, [Map<String, dynamic>? params]) {
    if (!_isInitialized) {
      warnLog('SDK not initialized. Call init() first.');
      return;
    }

    if (screenName.isEmpty) {
      warnLog('screen() requires a non-empty screenName');
      return;
    }

    trackScreen(instance._buffer, screenName, params);
  }

  /// Flush events immediately
  static Future<void> flush() async {
    if (!_isInitialized) {
      warnLog('SDK not initialized. Call init() first.');
      return;
    }

    await instance._buffer.flushImmediate();
    debugLog('Manual flush completed');
  }

  /// Stop the SDK and cleanup
  static Future<void> stop() async {
    if (!_isInitialized) return;

    debugLog('Stopping SDK...');

    // Flush remaining events
    await instance._buffer.flushImmediate();
    instance._buffer.stop();

    // Run all teardown functions
    for (final teardown in instance._teardownFns) {
      teardown();
    }
    instance._teardownFns.clear();

    // Dispose transport
    instance._transport.dispose();

    _isInitialized = false;
    debugLog('SDK stopped');
  }

  /// Get current session ID (for debugging)
  static String? get sessionId {
    if (!_isInitialized) return null;
    return instance._session.sessionId;
  }

  /// Get current visitor ID (for debugging)
  static String? get visitorId {
    if (!_isInitialized) return null;
    return instance._session.visitorId;
  }

  /// Get the event buffer (for advanced usage)
  static EventBuffer? get buffer {
    if (!_isInitialized) return null;
    return instance._buffer;
  }

  /// Get a navigator observer for automatic screen tracking
  ///
  /// Usage:
  /// ```dart
  /// MaterialApp(
  ///   navigatorObservers: [Galacha.navigatorObserver],
  /// )
  /// ```
  static GalachaNavigatorObserver get navigatorObserver {
    if (!_isInitialized) {
      throw StateError(
          'SDK not initialized. Call Galacha.init() before using navigatorObserver');
    }
    return GalachaNavigatorObserver(buffer: instance._buffer);
  }

  /// Get an HTTP client that logs network requests
  ///
  /// Usage:
  /// ```dart
  /// final client = Galacha.httpClient;
  /// final response = await client.get(Uri.parse('https://api.example.com'));
  /// ```
  static GalachaHttpClient get httpClient {
    if (!_isInitialized) {
      throw StateError(
          'SDK not initialized. Call Galacha.init() before using httpClient');
    }
    return GalachaHttpClient(
      buffer: instance._buffer,
      apiUrl: instance._config.apiUrl,
    );
  }

  /// Record an error manually
  static void recordError(Object error, [StackTrace? stackTrace]) {
    if (!_isInitialized) {
      warnLog('SDK not initialized. Call init() first.');
      return;
    }

    instance._errorRecorder?.recordError(error, stackTrace);
  }

  /// Generate a unique ID (utility)
  static String generateId() => utils.generateId();
}

// Export utils for external use
import 'utils.dart' as utils;
