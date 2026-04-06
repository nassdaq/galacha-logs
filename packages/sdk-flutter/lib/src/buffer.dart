/// Galacha Flutter SDK - Event Buffer
/// Handles event batching with dual flush triggers (time + count)

import 'dart:async';
import 'types.dart';
import 'session.dart';
import 'transport.dart';
import 'utils.dart';

/// Maximum events to retain on failed flush
const _maxRetryEvents = 100;

/// Buffers events and flushes them periodically or on threshold
class EventBuffer {
  final GalachaConfig config;
  final SessionManager session;
  final Transport transport;

  final List<GalachaEvent> _events = [];
  Timer? _timer;
  bool _flushing = false;

  EventBuffer({
    required this.config,
    required this.session,
    required this.transport,
  });

  /// Start periodic flush timer
  void start() {
    if (_timer != null) return;

    // Immediate flush on start for responsiveness
    Future.microtask(() => flush());

    // Set up periodic flush
    _timer = Timer.periodic(
      Duration(milliseconds: config.flushIntervalMs),
      (_) => flush(),
    );

    debugLog('Event buffer started');
  }

  /// Stop the flush timer
  void stop() {
    _timer?.cancel();
    _timer = null;
    debugLog('Event buffer stopped');
  }

  /// Add event to buffer
  void push(GalachaEvent event) {
    _events.add(event);
    debugLog('Event buffered:', event.type.name);

    // Threshold-based flush
    if (_events.length >= config.flushMaxEvents) {
      debugLog('Buffer threshold reached, flushing');
      flush();
    }
  }

  /// Flush events to transport with retry on failure
  Future<void> flush() async {
    if (_events.isEmpty || _flushing) {
      return;
    }

    _flushing = true;

    try {
      final batch = _buildBatch();
      final eventsToSend = List<GalachaEvent>.from(_events);
      _events.clear();

      final success = await transport.send(batch);

      if (!success) {
        // Re-queue failed events (limited to prevent memory issues)
        final eventsToRetry = eventsToSend.length > _maxRetryEvents
            ? eventsToSend.sublist(eventsToSend.length - _maxRetryEvents)
            : eventsToSend;
        _events.insertAll(0, eventsToRetry);
        if (_events.length > _maxRetryEvents) {
          _events.removeRange(_maxRetryEvents, _events.length);
        }
        warnLog(
            'Failed to send ${eventsToSend.length} events, ${eventsToRetry.length} re-queued');
      }
    } finally {
      _flushing = false;
    }
  }

  /// Immediate flush - used for app background
  Future<bool> flushImmediate() async {
    if (_events.isEmpty) {
      return true;
    }

    final batch = _buildBatch();
    final eventsToSend = List<GalachaEvent>.from(_events);
    _events.clear();

    final success = await transport.sendImmediate(batch);

    if (!success) {
      // Re-queue failed events
      final eventsToRetry = eventsToSend.length > _maxRetryEvents
          ? eventsToSend.sublist(eventsToSend.length - _maxRetryEvents)
          : eventsToSend;
      _events.insertAll(0, eventsToRetry);
      if (_events.length > _maxRetryEvents) {
        _events.removeRange(_maxRetryEvents, _events.length);
      }
    }

    return success;
  }

  /// Build event batch for transport
  EventBatch _buildBatch() {
    return EventBatch(
      visitorId: session.visitorId,
      sessionId: session.sessionId,
      events: List<GalachaEvent>.from(_events),
      userIdentifier: session.isIdentified ? session.userId : null,
      userTraits: session.isIdentified ? session.userTraits : null,
    );
  }

  /// Get current buffer size (for testing)
  int get size => _events.length;
}
