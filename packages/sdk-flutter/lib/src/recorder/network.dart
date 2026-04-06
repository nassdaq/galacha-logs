/// Galacha Flutter SDK - Network Recorder
/// Provides an HTTP client wrapper that logs network requests

import 'package:http/http.dart' as http;
import '../types.dart';
import '../buffer.dart';
import '../utils.dart';

/// HTTP client that records network requests
class GalachaHttpClient extends http.BaseClient {
  final http.Client _inner;
  final EventBuffer _buffer;
  final String _apiUrl;

  GalachaHttpClient({
    required EventBuffer buffer,
    required String apiUrl,
    http.Client? client,
  })  : _buffer = buffer,
        _apiUrl = apiUrl,
        _inner = client ?? http.Client();

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    // Skip recording our own API calls
    if (request.url.toString().contains(_apiUrl)) {
      return _inner.send(request);
    }

    final startTime = now();
    final method = request.method;
    final url = truncateUrl(request.url.toString());

    try {
      final response = await _inner.send(request);
      final duration = now() - startTime;

      final event = NetworkRequestEvent(
        method: method.toUpperCase(),
        url: url,
        status: response.statusCode,
        duration: duration,
        requestSize: request.contentLength,
        responseSize: response.contentLength,
      );

      _buffer.push(event);
      debugLog('Network request:', method, url, response.statusCode,
          '${duration}ms');

      return response;
    } catch (e) {
      final duration = now() - startTime;

      // Record failed request
      final event = NetworkRequestEvent(
        method: method.toUpperCase(),
        url: url,
        status: 0, // 0 indicates network error
        duration: duration,
      );

      _buffer.push(event);
      debugLog('Network request failed:', method, url, '${duration}ms');

      rethrow;
    }
  }

  @override
  void close() {
    _inner.close();
  }
}

/// Dio interceptor for network recording (if using Dio)
/// Usage:
/// ```dart
/// final dio = Dio();
/// dio.interceptors.add(GalachaDioInterceptor(buffer: buffer, apiUrl: apiUrl));
/// ```
class NetworkRecorderMixin {
  final EventBuffer buffer;
  final String apiUrl;

  NetworkRecorderMixin({required this.buffer, required this.apiUrl});

  /// Record a network request manually
  void recordRequest({
    required String method,
    required String url,
    required int status,
    required int duration,
    int? requestSize,
    int? responseSize,
  }) {
    // Skip our own API calls
    if (url.contains(apiUrl)) return;

    final event = NetworkRequestEvent(
      method: method.toUpperCase(),
      url: truncateUrl(url),
      status: status,
      duration: duration,
      requestSize: requestSize,
      responseSize: responseSize,
    );

    buffer.push(event);
    debugLog('Network request:', method, url, status, '${duration}ms');
  }
}
