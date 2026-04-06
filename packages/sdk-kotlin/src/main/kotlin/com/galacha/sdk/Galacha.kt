package com.galacha.sdk

import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.DisplayMetrics
import android.view.WindowManager
import com.galacha.sdk.recorder.*
import java.util.*

/**
 * Main Galacha SDK class
 */
object Galacha {
    private var config: GalachaConfig? = null
    private var session: SessionManager? = null
    private var transport: Transport? = null
    private var buffer: EventBuffer? = null
    private var lifecycleRecorder: LifecycleRecorder? = null
    private var errorRecorder: ErrorRecorder? = null
    private var touchRecorder: TouchRecorder? = null
    private var isInitialized = false

    /**
     * Check if SDK is initialized
     */
    val initialized: Boolean
        get() = isInitialized

    /**
     * Initialize the Galacha SDK
     *
     * @param context Application context
     * @param config SDK configuration
     */
    @JvmStatic
    fun initialize(context: Context, config: GalachaConfig) {
        if (isInitialized) {
            // Already initialized, just update identifier if provided
            config.identifier?.let { identifier ->
                session?.identify(identifier, config.traits)
                emitIdentifyEvent(identifier, config.traits)
            }
            return
        }

        this.config = config
        debugLog("Initializing with config:", config.projectKey)

        val appContext = context.applicationContext

        // Initialize session
        session = SessionManager(appContext, config.sessionTimeoutMs)

        // Initialize transport
        transport = Transport(config.apiUrl, config.projectKey)

        // Initialize buffer
        buffer = EventBuffer(config, session!!, transport!!)

        // Emit session meta event
        val deviceInfo = getDeviceInfo(appContext)
        val metaEvent = SessionMetaEvent(device = deviceInfo)
        buffer?.push(metaEvent)

        // Emit app launch event
        val launchEvent = AppLaunchEvent(coldStart = true)
        buffer?.push(launchEvent)

        // Handle initial identification
        config.identifier?.let { identifier ->
            session?.identify(identifier, config.traits)
            emitIdentifyEvent(identifier, config.traits)
        }

        // Start recorders
        if (appContext is Application) {
            lifecycleRecorder = LifecycleRecorder(buffer!!)
            appContext.registerActivityLifecycleCallbacks(lifecycleRecorder)
        }

        if (config.captureErrors) {
            errorRecorder = ErrorRecorder(buffer!!)
            errorRecorder?.start()
        }

        if (config.captureTouches) {
            touchRecorder = TouchRecorder(buffer!!)
        }

        // Start buffer
        buffer?.start()

        isInitialized = true
        debugLog("SDK initialized successfully")
    }

    /**
     * Identify the current user
     *
     * @param userId Unique user identifier (max 256 characters)
     * @param traits Optional user properties
     */
    @JvmStatic
    @JvmOverloads
    fun identify(userId: String, traits: Map<String, Any>? = null) {
        if (!isInitialized) {
            warnLog("SDK not initialized. Call initialize() first.")
            return
        }

        if (userId.isEmpty()) {
            warnLog("identify() requires a non-empty userId")
            return
        }

        val validUserId = if (userId.length > MAX_USER_ID_LENGTH) {
            userId.take(MAX_USER_ID_LENGTH)
        } else {
            userId
        }

        session?.identify(validUserId, traits)
        emitIdentifyEvent(validUserId, traits)
    }

    /**
     * Track a custom event
     *
     * @param name Event name (max 200 characters)
     * @param properties Optional event properties (JSON-serializable)
     */
    @JvmStatic
    @JvmOverloads
    fun track(name: String, properties: Map<String, Any>? = null) {
        if (!isInitialized) {
            warnLog("SDK not initialized. Call initialize() first.")
            return
        }

        val validName = validateEventName(name)
        if (validName == null) {
            warnLog("track() requires a non-empty string name")
            return
        }

        val sanitized = sanitizeProperties(properties)
        val event = CustomEvent(name = validName, properties = sanitized)
        buffer?.push(event)
        debugLog("Custom event tracked:", validName)
    }

    /**
     * Manually track a screen view
     *
     * @param screenName Name of the screen
     * @param params Optional screen parameters
     */
    @JvmStatic
    @JvmOverloads
    fun screen(screenName: String, params: Map<String, Any>? = null) {
        if (!isInitialized) {
            warnLog("SDK not initialized. Call initialize() first.")
            return
        }

        if (screenName.isEmpty()) {
            warnLog("screen() requires a non-empty screenName")
            return
        }

        val event = ScreenViewEvent(screenName = screenName, params = params)
        buffer?.push(event)
        debugLog("Screen view:", screenName)
    }

    /**
     * Flush events immediately
     *
     * @param callback Optional callback with success status
     */
    @JvmStatic
    @JvmOverloads
    fun flush(callback: ((Boolean) -> Unit)? = null) {
        if (!isInitialized) {
            warnLog("SDK not initialized. Call initialize() first.")
            callback?.invoke(false)
            return
        }

        buffer?.flushImmediate { success ->
            debugLog("Manual flush completed:", success)
            callback?.invoke(success)
        }
    }

    /**
     * Stop the SDK and cleanup
     */
    @JvmStatic
    fun stop() {
        if (!isInitialized) return

        debugLog("Stopping SDK...")

        // Flush remaining events
        buffer?.flushImmediate { }
        buffer?.stop()

        // Stop recorders
        errorRecorder?.stop()
        transport?.cancel()

        isInitialized = false
        debugLog("SDK stopped")
    }

    /**
     * Get current session ID
     */
    @JvmStatic
    val sessionId: String?
        get() = session?.sessionId

    /**
     * Get current visitor ID
     */
    @JvmStatic
    val visitorId: String?
        get() = session?.visitorId

    /**
     * Get the event buffer (for advanced usage)
     */
    @JvmStatic
    val eventBuffer: EventBuffer?
        get() = buffer

    /**
     * Get touch recorder for manual integration
     */
    @JvmStatic
    val touchRecorderInstance: TouchRecorder?
        get() = touchRecorder

    /**
     * Record an error manually
     */
    @JvmStatic
    fun recordError(throwable: Throwable) {
        errorRecorder?.recordError(throwable)
    }

    /**
     * Record an error with a custom message
     */
    @JvmStatic
    @JvmOverloads
    fun recordError(message: String, source: String? = null) {
        errorRecorder?.recordError(message, source)
    }

    /**
     * Get OkHttp interceptor for network recording
     */
    @JvmStatic
    fun getNetworkInterceptor(): GalachaInterceptor? {
        if (!isInitialized || buffer == null || config == null) {
            warnLog("SDK not initialized. Call initialize() first.")
            return null
        }
        return GalachaInterceptor(buffer!!, config!!.apiUrl)
    }

    private fun emitIdentifyEvent(userId: String, traits: Map<String, Any>?) {
        val event = IdentifyEvent(userId = userId, traits = traits)
        buffer?.push(event)
        debugLog("Identify event emitted:", userId)
    }

    private fun getDeviceInfo(context: Context): DeviceInfoEvent {
        val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val metrics = DisplayMetrics()

        @Suppress("DEPRECATION")
        windowManager.defaultDisplay.getMetrics(metrics)

        val locale = Locale.getDefault().toString()
        val timezone = TimeZone.getDefault().id

        // Get app version
        var appVersion: String? = null
        var appBuild: String? = null
        try {
            val packageInfo = context.packageManager.getPackageInfo(context.packageName, 0)
            appVersion = packageInfo.versionName
            appBuild = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                packageInfo.longVersionCode.toString()
            } else {
                @Suppress("DEPRECATION")
                packageInfo.versionCode.toString()
            }
        } catch (e: PackageManager.NameNotFoundException) {
            // Ignore
        }

        return DeviceInfoEvent(
            platform = "android",
            osVersion = Build.VERSION.RELEASE,
            deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}",
            appVersion = appVersion,
            appBuild = appBuild,
            screenWidth = metrics.widthPixels,
            screenHeight = metrics.heightPixels,
            screenScale = metrics.density.toDouble(),
            locale = locale,
            timezone = timezone
        )
    }
}
