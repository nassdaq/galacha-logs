/// Galacha Flutter SDK - Touch Recorder
/// Tracks touch interactions and gestures

import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';
import '../types.dart';
import '../buffer.dart';
import '../utils.dart';

/// Touch throttle interval (ms)
const _touchThrottleMs = 50;

/// Gesture detection thresholds
const _swipeThreshold = 50.0;
const _swipeVelocityThreshold = 300.0;
const _longPressThreshold = Duration(milliseconds: 500);

/// Widget that captures touch events from its subtree
class GalachaTouchDetector extends StatefulWidget {
  final Widget child;
  final EventBuffer buffer;
  final bool enabled;

  const GalachaTouchDetector({
    super.key,
    required this.child,
    required this.buffer,
    this.enabled = true,
  });

  @override
  State<GalachaTouchDetector> createState() => _GalachaTouchDetectorState();
}

class _GalachaTouchDetectorState extends State<GalachaTouchDetector> {
  Offset? _startPosition;
  DateTime? _startTime;
  int _lastMoveTime = 0;

  void _recordTouch(String action, double x, double y, [String? target]) {
    final event = TouchEvent(
      action: action,
      x: x,
      y: y,
      target: target,
    );
    widget.buffer.push(event);
  }

  void _recordGesture(
    String gesture, {
    String? direction,
    double? velocity,
    double? scale,
  }) {
    final event = GestureEvent(
      gesture: gesture,
      direction: direction,
      velocity: velocity,
      scale: scale,
    );
    widget.buffer.push(event);
    debugLog('Gesture:', gesture, direction, velocity);
  }

  void _onPointerDown(PointerDownEvent event) {
    if (!widget.enabled) return;

    _startPosition = event.position;
    _startTime = DateTime.now();

    _recordTouch('press', event.position.dx, event.position.dy);
  }

  void _onPointerMove(PointerMoveEvent event) {
    if (!widget.enabled) return;

    // Throttle move events
    final currentTime = now();
    if (currentTime - _lastMoveTime < _touchThrottleMs) return;
    _lastMoveTime = currentTime;

    _recordTouch('move', event.position.dx, event.position.dy);
  }

  void _onPointerUp(PointerUpEvent event) {
    if (!widget.enabled) return;

    _recordTouch('release', event.position.dx, event.position.dy);

    // Detect gestures
    if (_startPosition != null && _startTime != null) {
      final dx = event.position.dx - _startPosition!.dx;
      final dy = event.position.dy - _startPosition!.dy;
      final distance = (Offset(dx, dy)).distance;
      final duration = DateTime.now().difference(_startTime!);

      // Long press detection
      if (duration >= _longPressThreshold && distance < _swipeThreshold) {
        _recordTouch('long_press', event.position.dx, event.position.dy);
      }
      // Swipe detection
      else if (distance >= _swipeThreshold) {
        final velocity = distance / duration.inMilliseconds * 1000;
        if (velocity >= _swipeVelocityThreshold) {
          final direction = _detectSwipeDirection(dx, dy);
          _recordGesture('swipe', direction: direction, velocity: velocity);
        }
      }
    }

    _startPosition = null;
    _startTime = null;
  }

  String _detectSwipeDirection(double dx, double dy) {
    if (dx.abs() > dy.abs()) {
      return dx > 0 ? 'right' : 'left';
    } else {
      return dy > 0 ? 'down' : 'up';
    }
  }

  @override
  Widget build(BuildContext context) {
    return Listener(
      onPointerDown: _onPointerDown,
      onPointerMove: _onPointerMove,
      onPointerUp: _onPointerUp,
      behavior: HitTestBehavior.translucent,
      child: widget.child,
    );
  }
}

/// Standalone touch handlers for manual integration
class TouchHandlers {
  final EventBuffer buffer;
  int _lastMoveTime = 0;

  TouchHandlers({required this.buffer});

  void onTouchStart(double x, double y, [String? target]) {
    final event = TouchEvent(action: 'press', x: x, y: y, target: target);
    buffer.push(event);
  }

  void onTouchMove(double x, double y) {
    // Throttle
    final currentTime = now();
    if (currentTime - _lastMoveTime < _touchThrottleMs) return;
    _lastMoveTime = currentTime;

    final event = TouchEvent(action: 'move', x: x, y: y);
    buffer.push(event);
  }

  void onTouchEnd(double x, double y) {
    final event = TouchEvent(action: 'release', x: x, y: y);
    buffer.push(event);
  }
}
