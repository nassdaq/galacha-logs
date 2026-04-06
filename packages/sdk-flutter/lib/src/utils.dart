/// Galacha Flutter SDK - Utility Functions

import 'package:uuid/uuid.dart';

const _uuid = Uuid();

/// Generate a unique identifier (UUID v4)
String generateId() {
  return _uuid.v4();
}

/// Get current timestamp in milliseconds
int now() {
  return DateTime.now().millisecondsSinceEpoch;
}

/// Debug logging (only in debug mode)
void debugLog(String message, [Object? arg1, Object? arg2, Object? arg3]) {
  assert(() {
    final args = [arg1, arg2, arg3].where((a) => a != null).join(' ');
    print('[Galacha] $message ${args.isNotEmpty ? args : ''}');
    return true;
  }());
}

/// Warning logging
void warnLog(String message, [Object? arg1, Object? arg2]) {
  final args = [arg1, arg2].where((a) => a != null).join(' ');
  print('[Galacha] WARNING: $message ${args.isNotEmpty ? args : ''}');
}

/// Validate and sanitize event name
String? validateEventName(String? name, {int maxLength = 200}) {
  if (name == null || name.isEmpty) {
    return null;
  }
  return name.length > maxLength ? name.substring(0, maxLength) : name;
}

/// Truncate URL to prevent bloat
String truncateUrl(String url, {int maxLength = 2000}) {
  return url.length > maxLength ? '${url.substring(0, maxLength)}...' : url;
}

/// Sanitize properties to prevent issues with circular refs or huge objects
Map<String, dynamic>? sanitizeProperties(
  Map<String, dynamic>? properties, {
  int maxDepth = 5,
  int maxSize = 10000,
}) {
  if (properties == null) return null;

  try {
    // Deep copy with depth limit
    final sanitized = _deepCopy(properties, maxDepth, 0);

    // Check size (rough estimate)
    final size = sanitized.toString().length;
    if (size > maxSize) {
      warnLog('Properties exceed $maxSize bytes, truncating');
      return {'_truncated': true, '_originalSize': size};
    }

    return sanitized;
  } catch (e) {
    return {'_error': 'Failed to sanitize properties'};
  }
}

Map<String, dynamic> _deepCopy(
    Map<String, dynamic> source, int maxDepth, int currentDepth) {
  if (currentDepth >= maxDepth) {
    return {'_maxDepth': true};
  }

  final result = <String, dynamic>{};
  for (final entry in source.entries) {
    final value = entry.value;
    if (value is Map<String, dynamic>) {
      result[entry.key] = _deepCopy(value, maxDepth, currentDepth + 1);
    } else if (value is List) {
      result[entry.key] = _copyList(value, maxDepth, currentDepth + 1);
    } else if (value is String ||
        value is num ||
        value is bool ||
        value == null) {
      result[entry.key] = value;
    } else {
      result[entry.key] = value.toString();
    }
  }
  return result;
}

List<dynamic> _copyList(List<dynamic> source, int maxDepth, int currentDepth) {
  if (currentDepth >= maxDepth) {
    return ['[max depth]'];
  }

  return source.map((value) {
    if (value is Map<String, dynamic>) {
      return _deepCopy(value, maxDepth, currentDepth + 1);
    } else if (value is List) {
      return _copyList(value, maxDepth, currentDepth + 1);
    } else if (value is String ||
        value is num ||
        value is bool ||
        value == null) {
      return value;
    } else {
      return value.toString();
    }
  }).toList();
}
