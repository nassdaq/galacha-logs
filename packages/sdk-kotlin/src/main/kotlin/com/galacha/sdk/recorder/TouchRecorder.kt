package com.galacha.sdk.recorder

import android.view.MotionEvent
import android.view.View
import com.galacha.sdk.*

private const val TOUCH_THROTTLE_MS = 50L
private const val SWIPE_THRESHOLD = 50f
private const val SWIPE_VELOCITY_THRESHOLD = 300f
private const val LONG_PRESS_THRESHOLD = 500L

/**
 * Records touch events from a View
 */
class TouchRecorder(
    private val buffer: EventBuffer
) {
    private var lastMoveTime = 0L
    private var touchStartTime = 0L
    private var touchStartX = 0f
    private var touchStartY = 0f

    /**
     * Handle touch event from a view
     * @return true if the event was consumed
     */
    fun onTouchEvent(event: MotionEvent, view: View? = null): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touchStartTime = System.currentTimeMillis()
                touchStartX = event.x
                touchStartY = event.y

                val touchEvent = TouchEvent(
                    action = "press",
                    x = event.x.toDouble(),
                    y = event.y.toDouble(),
                    target = view?.contentDescription?.toString()
                )
                buffer.push(touchEvent)
            }

            MotionEvent.ACTION_MOVE -> {
                // Throttle move events
                val currentTime = now()
                if (currentTime - lastMoveTime < TOUCH_THROTTLE_MS) {
                    return false
                }
                lastMoveTime = currentTime

                val touchEvent = TouchEvent(
                    action = "move",
                    x = event.x.toDouble(),
                    y = event.y.toDouble()
                )
                buffer.push(touchEvent)
            }

            MotionEvent.ACTION_UP -> {
                val touchEvent = TouchEvent(
                    action = "release",
                    x = event.x.toDouble(),
                    y = event.y.toDouble()
                )
                buffer.push(touchEvent)

                // Detect gestures
                detectGestures(event.x, event.y)

                touchStartTime = 0
                touchStartX = 0f
                touchStartY = 0f
            }

            MotionEvent.ACTION_CANCEL -> {
                touchStartTime = 0
                touchStartX = 0f
                touchStartY = 0f
            }
        }

        return false
    }

    private fun detectGestures(endX: Float, endY: Float) {
        if (touchStartTime == 0L) return

        val duration = System.currentTimeMillis() - touchStartTime
        val dx = endX - touchStartX
        val dy = endY - touchStartY
        val distance = kotlin.math.sqrt(dx * dx + dy * dy)

        // Long press detection
        if (duration >= LONG_PRESS_THRESHOLD && distance < SWIPE_THRESHOLD) {
            val touchEvent = TouchEvent(
                action = "long_press",
                x = endX.toDouble(),
                y = endY.toDouble()
            )
            buffer.push(touchEvent)
            return
        }

        // Swipe detection
        if (distance >= SWIPE_THRESHOLD) {
            val velocity = distance / duration * 1000
            if (velocity >= SWIPE_VELOCITY_THRESHOLD) {
                val direction = detectSwipeDirection(dx, dy)
                val gestureEvent = GestureEvent(
                    gesture = "swipe",
                    direction = direction,
                    velocity = velocity.toDouble()
                )
                buffer.push(gestureEvent)
            }
        }
    }

    private fun detectSwipeDirection(dx: Float, dy: Float): String {
        return if (kotlin.math.abs(dx) > kotlin.math.abs(dy)) {
            if (dx > 0) "right" else "left"
        } else {
            if (dy > 0) "down" else "up"
        }
    }

    /**
     * Create a touch listener that records touch events
     */
    fun createTouchListener(): View.OnTouchListener {
        return View.OnTouchListener { view, event ->
            onTouchEvent(event, view)
            false // Don't consume the event
        }
    }
}

/**
 * Touch listener wrapper for easy integration
 */
class GalachaTouchListener(
    private val buffer: EventBuffer,
    private val delegate: View.OnTouchListener? = null
) : View.OnTouchListener {

    private val recorder = TouchRecorder(buffer)

    override fun onTouch(view: View, event: MotionEvent): Boolean {
        recorder.onTouchEvent(event, view)
        return delegate?.onTouch(view, event) ?: false
    }
}
