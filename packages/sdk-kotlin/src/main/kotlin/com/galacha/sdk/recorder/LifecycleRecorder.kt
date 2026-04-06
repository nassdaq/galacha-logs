package com.galacha.sdk.recorder

import android.app.Activity
import android.app.Application
import android.os.Bundle
import com.galacha.sdk.*

/**
 * Records app lifecycle changes using ActivityLifecycleCallbacks
 */
class LifecycleRecorder(
    private val buffer: EventBuffer
) : Application.ActivityLifecycleCallbacks {

    private var previousState = "active"
    private var activityCount = 0
    private var isInForeground = true

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
        // Not tracked
    }

    override fun onActivityStarted(activity: Activity) {
        activityCount++
        if (activityCount == 1 && !isInForeground) {
            // App came to foreground
            recordStateChange("active")
            isInForeground = true
        }
    }

    override fun onActivityResumed(activity: Activity) {
        // Screen view can be tracked here if desired
    }

    override fun onActivityPaused(activity: Activity) {
        // Not tracked
    }

    override fun onActivityStopped(activity: Activity) {
        activityCount--
        if (activityCount == 0 && isInForeground) {
            // App went to background
            recordStateChange("background")
            isInForeground = false

            // Flush when going to background
            debugLog("App going to background, flushing events")
            buffer.flushImmediate { }
        }
    }

    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {
        // Not tracked
    }

    override fun onActivityDestroyed(activity: Activity) {
        // Not tracked
    }

    private fun recordStateChange(newState: String) {
        debugLog("App state changed:", previousState, "->", newState)

        val event = AppStateChangeEvent(
            state = newState,
            previousState = previousState
        )
        buffer.push(event)

        previousState = newState
    }
}
