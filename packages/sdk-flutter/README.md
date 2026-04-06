# galacha

Flutter SDK for Galacha Logs - Session recording and analytics for mobile apps.

## Installation

Add to your `pubspec.yaml`:

```yaml
dependencies:
  galacha: ^0.1.0
```

Then run:

```bash
flutter pub get
```

## Quick Start

```dart
import 'package:galacha/galacha.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Initialize the SDK
  await Galacha.init(GalachaConfig(
    projectKey: 'pk_your_project_key',
  ));

  runApp(MyApp());
}

// Identify a user (optional)
Galacha.identify('user123', {
  'email': 'user@example.com',
  'plan': 'pro',
});

// Track custom events
Galacha.track('purchase', {
  'amount': 99.99,
  'currency': 'USD',
});
```

## Configuration Options

```dart
await Galacha.init(GalachaConfig(
  // Required
  projectKey: 'pk_xxx',

  // Optional - API endpoint (default: https://api.galacha.me)
  apiUrl: 'https://api.galacha.me',

  // Optional - Initial user identification
  identifier: 'user@email.com',
  traits: {'plan': 'pro'},

  // Optional - Feature flags (all default to true)
  captureTouches: true,    // Track touch events
  captureNetwork: true,     // Track network requests
  captureErrors: true,      // Track errors

  // Optional - Batching settings
  flushIntervalMs: 5000,    // Flush every 5 seconds
  flushMaxEvents: 50,       // Flush when 50 events buffered
  sessionTimeoutMs: 1800000, // 30 minute session timeout
));
```

## API Reference

### `Galacha.init(config)`

Initialize the SDK. Must be called after `WidgetsFlutterBinding.ensureInitialized()`.

```dart
await Galacha.init(GalachaConfig(
  projectKey: 'pk_xxx',
));
```

### `Galacha.identify(userId, traits?)`

Associate the current session with a user identity.

```dart
Galacha.identify('user123', {
  'email': 'user@example.com',
  'company': 'Acme Inc',
  'plan': 'enterprise',
});
```

### `Galacha.track(eventName, properties?)`

Track a custom event.

```dart
Galacha.track('button_clicked', {
  'button': 'checkout',
  'screen': 'cart',
});

Galacha.track('purchase_completed', {
  'orderId': '12345',
  'amount': 149.99,
  'items': 3,
});
```

### `Galacha.screen(screenName, params?)`

Manually track a screen view. Use this if not using `GalachaNavigatorObserver`.

```dart
Galacha.screen('ProductDetail', {
  'productId': 'abc123',
  'category': 'electronics',
});
```

### `Galacha.flush()`

Manually flush buffered events to the server.

```dart
await Galacha.flush();
```

### `Galacha.stop()`

Stop the SDK and cleanup resources.

```dart
await Galacha.stop();
```

## Navigation Tracking

For automatic screen tracking, add the navigator observer:

```dart
MaterialApp(
  navigatorObservers: [Galacha.navigatorObserver],
  // ...
);
```

Or with GoRouter:

```dart
final router = GoRouter(
  observers: [Galacha.navigatorObserver],
  routes: [...],
);
```

## Touch Tracking

For detailed touch tracking, wrap your app with `GalachaTouchDetector`:

```dart
GalachaTouchDetector(
  buffer: Galacha.buffer!,
  child: MaterialApp(
    // ...
  ),
)
```

## Network Tracking

Use the Galacha HTTP client to automatically log network requests:

```dart
final client = Galacha.httpClient;
final response = await client.get(Uri.parse('https://api.example.com/data'));
```

Or record requests manually:

```dart
final recorder = NetworkRecorderMixin(
  buffer: Galacha.buffer!,
  apiUrl: 'https://api.galacha.me',
);

recorder.recordRequest(
  method: 'GET',
  url: 'https://api.example.com/data',
  status: 200,
  duration: 150,
);
```

## Error Tracking

Errors are automatically captured. You can also record errors manually:

```dart
try {
  // risky operation
} catch (e, stackTrace) {
  Galacha.recordError(e, stackTrace);
}
```

For catching async errors, wrap your app:

```dart
void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Galacha.init(GalachaConfig(projectKey: 'pk_xxx'));

  ErrorRecorder.runZonedApp(
    () => runApp(MyApp()),
    buffer: Galacha.buffer!,
  );
}
```

## Event Types

The SDK automatically captures these events:

### App Lifecycle
- `app_state_change` - Foreground/background transitions
- `app_launch` - App launch events

### Navigation
- `screen_view` - Screen views (with navigator observer or manual)

### Interactions
- `touch` - Touch press, move, release, long press
- `gesture` - Swipes and other gestures

### Network
- `network_request` - HTTP requests with method, URL, status, duration

### Errors
- `js_error` - Flutter errors and uncaught exceptions

### Device
- `device_info` - Platform, OS version, screen dimensions
- `session_meta` - Session metadata on start

## Privacy

The SDK is designed with privacy in mind:

- **No screen recording** - We don't capture screenshots
- **Network body not captured** - Only metadata (URL, status, timing)
- **Local processing** - Events are batched locally before sending

## Debugging

In debug mode, the SDK logs information to the console:

```
[Galacha] Initializing with config: pk_xxx
[Galacha] Session initialized: abc123
[Galacha] Screen view: HomeScreen
[Galacha] Sent 10 events successfully
```

## Requirements

- Flutter >= 3.10.0
- Dart >= 3.0.0

## License

MIT
