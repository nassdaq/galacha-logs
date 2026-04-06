# Galacha Kotlin SDK

Kotlin/Android SDK for Galacha Logs - Session recording and analytics for Android apps.

## Installation

### Gradle (Kotlin DSL)

```kotlin
dependencies {
    implementation("com.galacha:sdk:0.1.0")
}
```

### Gradle (Groovy)

```groovy
dependencies {
    implementation 'com.galacha:sdk:0.1.0'
}
```

## Quick Start

```kotlin
import com.galacha.sdk.Galacha
import com.galacha.sdk.GalachaConfig

// Initialize the SDK (typically in Application.onCreate())
class MyApplication : Application() {
    override fun onCreate() {
        super.onCreate()

        Galacha.initialize(this, GalachaConfig(
            projectKey = "pk_your_project_key"
        ))
    }
}

// Identify a user (optional)
Galacha.identify("user123", mapOf(
    "email" to "user@example.com",
    "plan" to "pro"
))

// Track custom events
Galacha.track("purchase", mapOf(
    "amount" to 99.99,
    "currency" to "USD"
))
```

## Configuration Options

```kotlin
Galacha.initialize(context, GalachaConfig(
    // Required
    projectKey = "pk_xxx",

    // Optional - API endpoint (default: https://api.galacha.me)
    apiUrl = "https://api.galacha.me",

    // Optional - Initial user identification
    identifier = "user@email.com",
    traits = mapOf("plan" to "pro"),

    // Optional - Feature flags (all default to true)
    captureTouches = true,    // Track touch events
    captureNetwork = true,     // Track network requests
    captureErrors = true,      // Track errors

    // Optional - Batching settings
    flushIntervalMs = 5000,    // Flush every 5 seconds
    flushMaxEvents = 50,       // Flush when 50 events buffered
    sessionTimeoutMs = 1800000 // 30 minute session timeout
))
```

## API Reference

### `Galacha.initialize(context, config)`

Initialize the SDK. Should be called in `Application.onCreate()`.

```kotlin
Galacha.initialize(applicationContext, GalachaConfig(
    projectKey = "pk_xxx"
))
```

### `Galacha.identify(userId, traits?)`

Associate the current session with a user identity.

```kotlin
Galacha.identify("user123", mapOf(
    "email" to "user@example.com",
    "company" to "Acme Inc",
    "plan" to "enterprise"
))
```

### `Galacha.track(name, properties?)`

Track a custom event.

```kotlin
Galacha.track("button_clicked", mapOf(
    "button" to "checkout",
    "screen" to "cart"
))

Galacha.track("purchase_completed", mapOf(
    "orderId" to "12345",
    "amount" to 149.99,
    "items" to 3
))
```

### `Galacha.screen(screenName, params?)`

Manually track a screen view.

```kotlin
Galacha.screen("ProductDetail", mapOf(
    "productId" to "abc123",
    "category" to "electronics"
))
```

### `Galacha.flush(callback?)`

Manually flush buffered events to the server.

```kotlin
Galacha.flush { success ->
    println("Flush completed: $success")
}
```

### `Galacha.stop()`

Stop the SDK and cleanup resources.

```kotlin
Galacha.stop()
```

## Touch Tracking

For touch tracking, use the touch recorder:

```kotlin
// Option 1: Apply to a specific view
val touchListener = Galacha.touchRecorderInstance?.createTouchListener()
myView.setOnTouchListener(touchListener)

// Option 2: Use the wrapper listener
val touchListener = GalachaTouchListener(Galacha.eventBuffer!!)
myView.setOnTouchListener(touchListener)
```

## Network Tracking

Add the interceptor to your OkHttp client:

```kotlin
val client = OkHttpClient.Builder()
    .addInterceptor(Galacha.getNetworkInterceptor()!!)
    .build()
```

Or use the mixin for manual recording:

```kotlin
val recorder = NetworkRecorderMixin(
    buffer = Galacha.eventBuffer!!,
    apiUrl = "https://api.galacha.me"
)

recorder.recordRequest(
    method = "GET",
    url = "https://api.example.com/data",
    status = 200,
    duration = 150
)
```

## Error Tracking

Errors are automatically captured. You can also record errors manually:

```kotlin
try {
    // risky operation
} catch (e: Exception) {
    Galacha.recordError(e)
}

// Or with a custom message
Galacha.recordError("Something went wrong", "CustomSource")
```

## Activity/Fragment Integration

Track screen views in Activities:

```kotlin
class MyActivity : AppCompatActivity() {
    override fun onResume() {
        super.onResume()
        Galacha.screen("MyActivity")
    }
}
```

Or in Fragments:

```kotlin
class MyFragment : Fragment() {
    override fun onResume() {
        super.onResume()
        Galacha.screen("MyFragment")
    }
}
```

## Java Usage

The SDK is fully compatible with Java:

```java
import com.galacha.sdk.Galacha;
import com.galacha.sdk.GalachaConfig;

// Initialize
Galacha.initialize(context, new GalachaConfig(
    "pk_xxx",           // projectKey
    "https://api.galacha.me", // apiUrl
    null,               // identifier
    null,               // traits
    true,               // captureTouches
    true,               // captureNetwork
    true,               // captureErrors
    5000,               // flushIntervalMs
    50,                 // flushMaxEvents
    1800000             // sessionTimeoutMs
));

// Track events
Map<String, Object> props = new HashMap<>();
props.put("amount", 99.99);
Galacha.track("purchase", props);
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

## ProGuard/R8

If you're using ProGuard or R8, add these rules:

```proguard
-keep class com.galacha.sdk.** { *; }
-keepclassmembers class com.galacha.sdk.** { *; }
```

## Requirements

- Android API 21+ (Android 5.0 Lollipop)
- Kotlin 1.8+ or Java 8+

## License

MIT
