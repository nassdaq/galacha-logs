# Galacha SDK ProGuard Rules

# Keep the SDK classes
-keep class com.galacha.sdk.** { *; }
-keepclassmembers class com.galacha.sdk.** { *; }

# Keep event types
-keep class com.galacha.sdk.*Event { *; }
-keep class com.galacha.sdk.*Batch { *; }
-keep class com.galacha.sdk.*Config { *; }

# Keep JSON serialization
-keepclassmembers class * {
    public <init>(android.content.Context);
}
