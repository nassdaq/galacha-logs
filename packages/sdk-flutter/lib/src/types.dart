/// Galacha Flutter SDK - Type Definitions

/// Configuration options for the Galacha SDK
class GalachaConfig {
  /// Required API key for authentication
  final String projectKey;

  /// API endpoint URL (default: https://api.galacha.me)
  final String apiUrl;

  /// Optional user identifier
  final String? identifier;

  /// Optional user traits/properties
  final Map<String, dynamic>? traits;

  /// Capture touch events (default: true)
  final bool captureTouches;

  /// Capture network requests (default: true)
  final bool captureNetwork;

  /// Capture errors (default: true)
  final bool captureErrors;

  /// Event flush interval in milliseconds (default: 5000)
  final int flushIntervalMs;

  /// Max events before flush (default: 50)
  final int flushMaxEvents;

  /// Session timeout in milliseconds (default: 1800000 / 30 minutes)
  final int sessionTimeoutMs;

  const GalachaConfig({
    required this.projectKey,
    this.apiUrl = 'https://api.galacha.me',
    this.identifier,
    this.traits,
    this.captureTouches = true,
    this.captureNetwork = true,
    this.captureErrors = true,
    this.flushIntervalMs = 5000,
    this.flushMaxEvents = 50,
    this.sessionTimeoutMs = 1800000,
  });
}

/// Mobile-specific event types
enum MobileEventType {
  // App lifecycle
  appStateChange,
  appLaunch,
  appCrash,

  // Navigation
  screenView,
  navigationStateChange,

  // Interactions
  touch,
  gesture,

  // Device
  deviceInfo,
  memoryWarning,

  // Shared with web
  identify,
  networkRequest,
  jsError,
  custom,
  sessionMeta,
}

/// Base event class
abstract class GalachaEvent {
  final MobileEventType type;
  final int timestamp;

  GalachaEvent({
    required this.type,
    int? timestamp,
  }) : timestamp = timestamp ?? DateTime.now().millisecondsSinceEpoch;

  Map<String, dynamic> toJson();
}

/// App state change event
class AppStateChangeEvent extends GalachaEvent {
  final String state;
  final String? previousState;

  AppStateChangeEvent({
    required this.state,
    this.previousState,
    super.timestamp,
  }) : super(type: MobileEventType.appStateChange);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'app_state_change',
        'timestamp': timestamp,
        'state': state,
        if (previousState != null) 'previousState': previousState,
      };
}

/// App launch event
class AppLaunchEvent extends GalachaEvent {
  final bool coldStart;

  AppLaunchEvent({
    required this.coldStart,
    super.timestamp,
  }) : super(type: MobileEventType.appLaunch);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'app_launch',
        'timestamp': timestamp,
        'coldStart': coldStart,
      };
}

/// Screen view event
class ScreenViewEvent extends GalachaEvent {
  final String screenName;
  final Map<String, dynamic>? params;

  ScreenViewEvent({
    required this.screenName,
    this.params,
    super.timestamp,
  }) : super(type: MobileEventType.screenView);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'screen_view',
        'timestamp': timestamp,
        'screenName': screenName,
        if (params != null) 'params': params,
      };
}

/// Touch event
class TouchEvent extends GalachaEvent {
  final String action;
  final double x;
  final double y;
  final String? target;

  TouchEvent({
    required this.action,
    required this.x,
    required this.y,
    this.target,
    super.timestamp,
  }) : super(type: MobileEventType.touch);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'touch',
        'timestamp': timestamp,
        'action': action,
        'x': x.round(),
        'y': y.round(),
        if (target != null) 'target': target,
      };
}

/// Gesture event
class GestureEvent extends GalachaEvent {
  final String gesture;
  final String? direction;
  final double? velocity;
  final double? scale;

  GestureEvent({
    required this.gesture,
    this.direction,
    this.velocity,
    this.scale,
    super.timestamp,
  }) : super(type: MobileEventType.gesture);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'gesture',
        'timestamp': timestamp,
        'gesture': gesture,
        if (direction != null) 'direction': direction,
        if (velocity != null) 'velocity': velocity,
        if (scale != null) 'scale': scale,
      };
}

/// Device info event
class DeviceInfoEvent extends GalachaEvent {
  final String platform;
  final String osVersion;
  final String deviceModel;
  final String? appVersion;
  final String? appBuild;
  final int screenWidth;
  final int screenHeight;
  final double screenScale;
  final String locale;
  final String timezone;

  DeviceInfoEvent({
    required this.platform,
    required this.osVersion,
    required this.deviceModel,
    this.appVersion,
    this.appBuild,
    required this.screenWidth,
    required this.screenHeight,
    required this.screenScale,
    required this.locale,
    required this.timezone,
    super.timestamp,
  }) : super(type: MobileEventType.deviceInfo);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'device_info',
        'timestamp': timestamp,
        'platform': platform,
        'osVersion': osVersion,
        'deviceModel': deviceModel,
        if (appVersion != null) 'appVersion': appVersion,
        if (appBuild != null) 'appBuild': appBuild,
        'screenWidth': screenWidth,
        'screenHeight': screenHeight,
        'screenScale': screenScale,
        'locale': locale,
        'timezone': timezone,
      };
}

/// Network request event
class NetworkRequestEvent extends GalachaEvent {
  final String method;
  final String url;
  final int status;
  final int duration;
  final int? requestSize;
  final int? responseSize;

  NetworkRequestEvent({
    required this.method,
    required this.url,
    required this.status,
    required this.duration,
    this.requestSize,
    this.responseSize,
    super.timestamp,
  }) : super(type: MobileEventType.networkRequest);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'network_request',
        'timestamp': timestamp,
        'method': method,
        'url': url,
        'status': status,
        'duration': duration,
        if (requestSize != null) 'requestSize': requestSize,
        if (responseSize != null) 'responseSize': responseSize,
      };
}

/// Error event
class ErrorEvent extends GalachaEvent {
  final String message;
  final String? source;
  final String? stack;

  ErrorEvent({
    required this.message,
    this.source,
    this.stack,
    super.timestamp,
  }) : super(type: MobileEventType.jsError);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'js_error',
        'timestamp': timestamp,
        'message': message,
        if (source != null) 'source': source,
        if (stack != null) 'stack': stack,
      };
}

/// Identify event
class IdentifyEvent extends GalachaEvent {
  final String userId;
  final Map<String, dynamic>? traits;

  IdentifyEvent({
    required this.userId,
    this.traits,
    super.timestamp,
  }) : super(type: MobileEventType.identify);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'identify',
        'timestamp': timestamp,
        'userId': userId,
        if (traits != null) 'traits': traits,
      };
}

/// Custom event
class CustomEvent extends GalachaEvent {
  final String name;
  final Map<String, dynamic>? properties;

  CustomEvent({
    required this.name,
    this.properties,
    super.timestamp,
  }) : super(type: MobileEventType.custom);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'custom',
        'timestamp': timestamp,
        'name': name,
        if (properties != null) 'properties': properties,
      };
}

/// Session meta event
class SessionMetaEvent extends GalachaEvent {
  final DeviceInfoEvent device;

  SessionMetaEvent({
    required this.device,
    super.timestamp,
  }) : super(type: MobileEventType.sessionMeta);

  @override
  Map<String, dynamic> toJson() => {
        'type': 'session_meta',
        'timestamp': timestamp,
        'device': device.toJson(),
      };
}

/// Event batch for transport
class EventBatch {
  final String visitorId;
  final String sessionId;
  final List<GalachaEvent> events;
  final String? userIdentifier;
  final Map<String, dynamic>? userTraits;
  final String platform = 'flutter';

  EventBatch({
    required this.visitorId,
    required this.sessionId,
    required this.events,
    this.userIdentifier,
    this.userTraits,
  });

  Map<String, dynamic> toJson() => {
        'visitor_id': visitorId,
        'session_id': sessionId,
        'events': events.map((e) => e.toJson()).toList(),
        if (userIdentifier != null) 'user_identifier': userIdentifier,
        if (userTraits != null) 'user_traits': userTraits,
        'platform': platform,
      };
}
