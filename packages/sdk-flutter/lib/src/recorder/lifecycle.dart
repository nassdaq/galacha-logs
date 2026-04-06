/// Galacha Flutter SDK - App Lifecycle Recorder
/// Tracks app state changes (foreground/background)

import 'package:flutter/widgets.dart';
import '../types.dart';
import '../buffer.dart';
import '../utils.dart';

/// Records app lifecycle changes
class LifecycleRecorder with WidgetsBindingObserver {
  final EventBuffer buffer;
  AppLifecycleState? _previousState;
  bool _started = false;

  LifecycleRecorder({required this.buffer});

  /// Start recording lifecycle events
  void start() {
    if (_started) return;

    WidgetsBinding.instance.addObserver(this);
    _previousState = WidgetsBinding.instance.lifecycleState;
    _started = true;

    debugLog('Lifecycle recorder started');
  }

  /// Stop recording lifecycle events
  void stop() {
    if (!_started) return;

    WidgetsBinding.instance.removeObserver(this);
    _started = false;

    debugLog('Lifecycle recorder stopped');
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final stateName = _stateToString(state);
    final previousStateName =
        _previousState != null ? _stateToString(_previousState!) : null;

    debugLog('App state changed:', previousStateName, '->', stateName);

    final event = AppStateChangeEvent(
      state: stateName,
      previousState: previousStateName,
    );

    buffer.push(event);

    // Flush immediately when going to background
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive ||
        state == AppLifecycleState.detached) {
      debugLog('App going to background, flushing events');
      buffer.flushImmediate();
    }

    _previousState = state;
  }

  String _stateToString(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.resumed:
        return 'active';
      case AppLifecycleState.inactive:
        return 'inactive';
      case AppLifecycleState.paused:
        return 'background';
      case AppLifecycleState.detached:
        return 'detached';
      case AppLifecycleState.hidden:
        return 'hidden';
    }
  }
}
