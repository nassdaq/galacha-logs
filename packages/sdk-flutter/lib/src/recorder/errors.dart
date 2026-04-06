/// Galacha Flutter SDK - Error Recorder
/// Captures Flutter and Dart errors

import 'dart:async';
import 'package:flutter/foundation.dart';
import '../types.dart';
import '../buffer.dart';
import '../utils.dart';

/// Records Flutter and Dart errors
class ErrorRecorder {
  final EventBuffer buffer;
  FlutterExceptionHandler? _originalErrorHandler;
  bool _started = false;

  ErrorRecorder({required this.buffer});

  /// Start recording errors
  void start() {
    if (_started) return;

    // Capture Flutter errors
    _originalErrorHandler = FlutterError.onError;
    FlutterError.onError = _handleFlutterError;

    _started = true;
    debugLog('Error recorder started');
  }

  /// Stop recording errors
  void stop() {
    if (!_started) return;

    FlutterError.onError = _originalErrorHandler;
    _originalErrorHandler = null;
    _started = false;

    debugLog('Error recorder stopped');
  }

  void _handleFlutterError(FlutterErrorDetails details) {
    debugLog('Captured Flutter error:', details.exception);

    final event = ErrorEvent(
      message: details.exception.toString(),
      source: 'FlutterError',
      stack: details.stack?.toString(),
    );

    buffer.push(event);

    // Call original handler
    if (_originalErrorHandler != null) {
      _originalErrorHandler!(details);
    } else {
      // Default behavior in release mode
      FlutterError.presentError(details);
    }
  }

  /// Record a custom error
  void recordError(Object error, [StackTrace? stackTrace]) {
    debugLog('Recording error:', error);

    final event = ErrorEvent(
      message: error.toString(),
      source: error.runtimeType.toString(),
      stack: stackTrace?.toString(),
    );

    buffer.push(event);
  }

  /// Setup zone error handling for uncaught async errors
  /// Call this to wrap your app's runApp call
  static void runZonedApp(
    void Function() body, {
    required EventBuffer buffer,
  }) {
    runZonedGuarded(
      body,
      (error, stackTrace) {
        debugLog('Captured zone error:', error);

        final event = ErrorEvent(
          message: error.toString(),
          source: 'ZoneError',
          stack: stackTrace.toString(),
        );

        buffer.push(event);
      },
    );
  }
}
