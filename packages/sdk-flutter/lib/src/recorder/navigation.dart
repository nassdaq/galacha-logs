/// Galacha Flutter SDK - Navigation Recorder
/// Tracks screen views and navigation changes

import 'package:flutter/widgets.dart';
import '../types.dart';
import '../buffer.dart';
import '../utils.dart';

/// Navigator observer that records screen views
class GalachaNavigatorObserver extends NavigatorObserver {
  final EventBuffer buffer;
  String? _currentRoute;

  GalachaNavigatorObserver({required this.buffer});

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    super.didPush(route, previousRoute);
    _recordScreenView(route);
  }

  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) {
    super.didPop(route, previousRoute);
    if (previousRoute != null) {
      _recordScreenView(previousRoute);
    }
  }

  @override
  void didReplace({Route<dynamic>? newRoute, Route<dynamic>? oldRoute}) {
    super.didReplace(newRoute: newRoute, oldRoute: oldRoute);
    if (newRoute != null) {
      _recordScreenView(newRoute);
    }
  }

  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) {
    super.didRemove(route, previousRoute);
    if (previousRoute != null) {
      _recordScreenView(previousRoute);
    }
  }

  void _recordScreenView(Route<dynamic> route) {
    final routeName = route.settings.name ?? route.runtimeType.toString();

    // Deduplicate consecutive same-screen events
    if (routeName == _currentRoute) return;
    _currentRoute = routeName;

    final params = route.settings.arguments;
    Map<String, dynamic>? paramsMap;

    if (params is Map<String, dynamic>) {
      paramsMap = params;
    } else if (params != null) {
      paramsMap = {'arguments': params.toString()};
    }

    final event = ScreenViewEvent(
      screenName: routeName,
      params: paramsMap,
    );

    buffer.push(event);
    debugLog('Screen view:', routeName, paramsMap);
  }
}

/// Mixin for manual screen tracking
mixin ScreenTracker {
  EventBuffer get buffer;

  /// Track a screen view manually
  void trackScreen(String screenName, [Map<String, dynamic>? params]) {
    final event = ScreenViewEvent(
      screenName: screenName,
      params: params,
    );

    buffer.push(event);
    debugLog('Manual screen view:', screenName);
  }
}

/// Track a screen view (standalone function)
void trackScreen(
  EventBuffer buffer,
  String screenName, [
  Map<String, dynamic>? params,
]) {
  final event = ScreenViewEvent(
    screenName: screenName,
    params: params,
  );

  buffer.push(event);
  debugLog('Screen view:', screenName);
}
