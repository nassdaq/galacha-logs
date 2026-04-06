/// Galacha Flutter SDK - Transport Layer
/// Handles API communication with retries and exponential backoff

import 'dart:async';
import 'package:http/http.dart' as http;
import 'types.dart';
import 'compress.dart';
import 'utils.dart';

const _maxRetries = 3;
const _retryBaseMs = 1000;

/// Handles sending event batches to the API
class Transport {
  final String apiUrl;
  final String projectKey;
  final http.Client _client;
  Future<void> _queue = Future.value();

  Transport({
    required this.apiUrl,
    required this.projectKey,
    http.Client? client,
  }) : _client = client ?? http.Client();

  /// Send event batch to API (non-blocking, queued)
  Future<bool> send(EventBatch batch) {
    final completer = Completer<bool>();

    _queue = _queue.then((_) async {
      final result = await _sendWithRetry(batch, 0);
      completer.complete(result);
    }).catchError((e) {
      completer.complete(false);
    });

    return completer.future;
  }

  /// Send with retry logic and exponential backoff
  Future<bool> _sendWithRetry(EventBatch batch, int attempt) async {
    final json = batch.toJson();
    final jsonString = _encodeJson(json);
    final compressed = compress(jsonString);

    final url = Uri.parse('$apiUrl/api/v1/events');
    final headers = <String, String>{
      'X-API-Key': projectKey,
    };

    if (compressed.compressed) {
      headers['Content-Type'] = 'application/octet-stream';
      headers['Content-Encoding'] = 'gzip';
    } else {
      headers['Content-Type'] = 'application/json';
    }

    try {
      final response = await _client.post(
        url,
        headers: headers,
        body: compressed.body,
      );

      if (response.statusCode >= 200 && response.statusCode < 300) {
        debugLog('Sent ${batch.events.length} events successfully');
        return true;
      }

      // Client error (except rate limit) - don't retry
      if (response.statusCode >= 400 &&
          response.statusCode < 500 &&
          response.statusCode != 429) {
        warnLog('Client error ${response.statusCode}, not retrying');
        return false;
      }

      // Server error or rate limit - retry
      if (attempt < _maxRetries - 1) {
        final delay = _retryBaseMs * (1 << attempt); // Exponential backoff
        debugLog('Retrying in ${delay}ms (attempt ${attempt + 1}/$_maxRetries)');
        await Future.delayed(Duration(milliseconds: delay));
        return _sendWithRetry(batch, attempt + 1);
      }

      warnLog('Failed to send events after $_maxRetries attempts');
      return false;
    } catch (e) {
      // Network error - retry
      if (attempt < _maxRetries - 1) {
        final delay = _retryBaseMs * (1 << attempt);
        debugLog('Network error, retrying in ${delay}ms');
        await Future.delayed(Duration(milliseconds: delay));
        return _sendWithRetry(batch, attempt + 1);
      }

      warnLog('Network error, exhausted retries:', e);
      return false;
    }
  }

  /// Immediate send (bypass queue) - used for urgent flushes
  Future<bool> sendImmediate(EventBatch batch) {
    return _sendWithRetry(batch, 0);
  }

  /// Dispose the HTTP client
  void dispose() {
    _client.close();
  }

  String _encodeJson(Map<String, dynamic> json) {
    // Manual JSON encoding to handle nested objects
    return _jsonEncode(json);
  }

  String _jsonEncode(dynamic value) {
    if (value == null) return 'null';
    if (value is bool) return value.toString();
    if (value is num) return value.toString();
    if (value is String) return '"${_escapeString(value)}"';
    if (value is List) {
      return '[${value.map(_jsonEncode).join(',')}]';
    }
    if (value is Map) {
      final entries = value.entries
          .map((e) => '"${_escapeString(e.key.toString())}":${_jsonEncode(e.value)}')
          .join(',');
      return '{$entries}';
    }
    return '"${_escapeString(value.toString())}"';
  }

  String _escapeString(String s) {
    return s
        .replaceAll('\\', '\\\\')
        .replaceAll('"', '\\"')
        .replaceAll('\n', '\\n')
        .replaceAll('\r', '\\r')
        .replaceAll('\t', '\\t');
  }
}
