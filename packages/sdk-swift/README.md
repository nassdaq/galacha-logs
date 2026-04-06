# Galacha Swift SDK

Swift SDK for Galacha Logs - Session recording and analytics for iOS, macOS, tvOS, and watchOS apps.

## Installation

### Swift Package Manager

Add to your `Package.swift`:

```swift
dependencies: [
    .package(url: "https://github.com/galacha/logs.git", from: "0.1.0")
]
```

Or in Xcode: File → Add Package Dependencies → Enter the repository URL.

### CocoaPods

```ruby
pod 'Galacha', '~> 0.1.0'
```

## Quick Start

```swift
import Galacha

// Initialize the SDK (typically in AppDelegate or @main)
Galacha.initialize(config: GalachaConfig(
    projectKey: "pk_your_project_key"
))

// Identify a user (optional)
Galacha.identify("user123", traits: [
    "email": "user@example.com",
    "plan": "pro"
])

// Track custom events
Galacha.track("purchase", properties: [
    "amount": 99.99,
    "currency": "USD"
])
```

## Configuration Options

```swift
Galacha.initialize(config: GalachaConfig(
    // Required
    projectKey: "pk_xxx",

    // Optional - API endpoint (default: https://api.galacha.me)
    apiUrl: "https://api.galacha.me",

    // Optional - Initial user identification
    identifier: "user@email.com",
    traits: ["plan": "pro"],

    // Optional - Feature flags (all default to true)
    captureTouches: true,    // Track touch events
    captureNetwork: true,     // Track network requests
    captureErrors: true,      // Track errors

    // Optional - Batching settings
    flushIntervalMs: 5000,    // Flush every 5 seconds
    flushMaxEvents: 50,       // Flush when 50 events buffered
    sessionTimeoutMs: 1800000 // 30 minute session timeout
))
```

## API Reference

### `Galacha.initialize(config:)`

Initialize the SDK. Should be called early in app launch.

```swift
Galacha.initialize(config: GalachaConfig(
    projectKey: "pk_xxx"
))
```

### `Galacha.identify(_:traits:)`

Associate the current session with a user identity.

```swift
Galacha.identify("user123", traits: [
    "email": "user@example.com",
    "company": "Acme Inc",
    "plan": "enterprise"
])
```

### `Galacha.track(_:properties:)`

Track a custom event.

```swift
Galacha.track("button_clicked", properties: [
    "button": "checkout",
    "screen": "cart"
])

Galacha.track("purchase_completed", properties: [
    "orderId": "12345",
    "amount": 149.99,
    "items": 3
])
```

### `Galacha.screen(_:params:)`

Manually track a screen view.

```swift
Galacha.screen("ProductDetail", params: [
    "productId": "abc123",
    "category": "electronics"
])
```

### `Galacha.flush(completion:)`

Manually flush buffered events to the server.

```swift
Galacha.flush { success in
    print("Flush completed: \(success)")
}
```

### `Galacha.stop()`

Stop the SDK and cleanup resources.

```swift
Galacha.stop()
```

## Touch Tracking

For touch tracking in iOS, use `GalachaTouchWindow`:

```swift
// In your SceneDelegate or AppDelegate
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        let touchWindow = GalachaTouchWindow(windowScene: windowScene)
        touchWindow.touchRecorder = Galacha.touchRecorder

        window = touchWindow
        window?.rootViewController = YourRootViewController()
        window?.makeKeyAndVisible()
    }
}
```

Or record touches manually:

```swift
if let recorder = Galacha.touchRecorder {
    recorder.touchBegan(at: point)
    recorder.touchMoved(to: point)
    recorder.touchEnded(at: point)
}
```

## Network Tracking

Option 1: Use the URL protocol (automatic):

```swift
// Register the protocol
GalachaURLProtocol.register()

// Use with URLSession configuration
let config = URLSessionConfiguration.default
config.protocolClasses = [GalachaURLProtocol.self] + (config.protocolClasses ?? [])
let session = URLSession(configuration: config)
```

Option 2: Record manually:

```swift
let recorder = NetworkRecorderMixin(
    buffer: Galacha.eventBuffer!,
    apiUrl: "https://api.galacha.me"
)

recorder.recordRequest(
    method: "GET",
    url: "https://api.example.com/data",
    status: 200,
    duration: 150
)
```

## Error Tracking

Errors are automatically captured. You can also record errors manually:

```swift
do {
    try riskyOperation()
} catch {
    Galacha.recordError(error)
}
```

## SwiftUI Integration

```swift
import SwiftUI
import Galacha

@main
struct MyApp: App {
    init() {
        Galacha.initialize(config: GalachaConfig(
            projectKey: "pk_xxx"
        ))
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .onAppear {
                    Galacha.screen("ContentView")
                }
        }
    }
}
```

## Event Types

The SDK automatically captures these events:

### App Lifecycle
- `app_state_change` - Foreground/background transitions
- `app_launch` - App launch events

### Interactions
- `touch` - Touch press, move, release, long press
- `gesture` - Swipes and other gestures

### Network
- `network_request` - HTTP requests with method, URL, status, duration

### Errors
- `js_error` - Uncaught exceptions and errors

### Device
- `device_info` - Platform, OS version, screen dimensions
- `session_meta` - Session metadata on start

## Privacy

The SDK is designed with privacy in mind:

- **No screen recording** - We don't capture screenshots
- **Network body not captured** - Only metadata (URL, status, timing)
- **Local processing** - Events are batched locally before sending

## Requirements

- iOS 13.0+ / macOS 10.15+ / tvOS 13.0+ / watchOS 6.0+
- Swift 5.7+
- Xcode 14.0+

## License

MIT
