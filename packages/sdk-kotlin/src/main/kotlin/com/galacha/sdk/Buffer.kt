package com.galacha.sdk

import android.os.Handler
import android.os.Looper
import java.util.concurrent.CopyOnWriteArrayList

private const val MAX_RETRY_EVENTS = 100

/**
 * Buffers events and flushes them periodically or on threshold
 */
class EventBuffer(
    private val config: GalachaConfig,
    private val session: SessionManager,
    private val transport: Transport
) {
    private val events = CopyOnWriteArrayList<GalachaEvent>()
    private val handler = Handler(Looper.getMainLooper())
    private var flushRunnable: Runnable? = null
    private var flushing = false

    /**
     * Start periodic flush timer
     */
    fun start() {
        if (flushRunnable != null) return

        // Immediate flush on start
        handler.post { flush() }

        // Set up periodic flush
        flushRunnable = object : Runnable {
            override fun run() {
                flush()
                handler.postDelayed(this, config.flushIntervalMs)
            }
        }
        handler.postDelayed(flushRunnable!!, config.flushIntervalMs)

        debugLog("Event buffer started")
    }

    /**
     * Stop the flush timer
     */
    fun stop() {
        flushRunnable?.let { handler.removeCallbacks(it) }
        flushRunnable = null
        debugLog("Event buffer stopped")
    }

    /**
     * Add event to buffer
     */
    fun push(event: GalachaEvent) {
        events.add(event)
        debugLog("Event buffered:", event.type.value)

        // Threshold-based flush
        if (events.size >= config.flushMaxEvents) {
            debugLog("Buffer threshold reached, flushing")
            handler.post { flush() }
        }
    }

    /**
     * Flush events to transport with retry on failure
     */
    fun flush() {
        if (events.isEmpty() || flushing) return

        flushing = true

        val batch = buildBatch()
        val eventsToSend = events.toList()
        events.clear()

        transport.send(batch) { success ->
            if (!success) {
                // Re-queue failed events
                val eventsToRetry = if (eventsToSend.size > MAX_RETRY_EVENTS) {
                    eventsToSend.takeLast(MAX_RETRY_EVENTS)
                } else {
                    eventsToSend
                }
                events.addAll(0, eventsToRetry)
                if (events.size > MAX_RETRY_EVENTS) {
                    while (events.size > MAX_RETRY_EVENTS) {
                        events.removeAt(events.size - 1)
                    }
                }
                warnLog("Failed to send ${eventsToSend.size} events, ${eventsToRetry.size} re-queued")
            }
            flushing = false
        }
    }

    /**
     * Immediate flush - used for app background
     */
    fun flushImmediate(callback: (Boolean) -> Unit) {
        if (events.isEmpty()) {
            callback(true)
            return
        }

        val batch = buildBatch()
        val eventsToSend = events.toList()
        events.clear()

        transport.send(batch) { success ->
            if (!success) {
                // Re-queue failed events
                val eventsToRetry = if (eventsToSend.size > MAX_RETRY_EVENTS) {
                    eventsToSend.takeLast(MAX_RETRY_EVENTS)
                } else {
                    eventsToSend
                }
                events.addAll(0, eventsToRetry)
                if (events.size > MAX_RETRY_EVENTS) {
                    while (events.size > MAX_RETRY_EVENTS) {
                        events.removeAt(events.size - 1)
                    }
                }
            }
            callback(success)
        }
    }

    /**
     * Build event batch for transport
     */
    private fun buildBatch(): EventBatch {
        return EventBatch(
            visitorId = session.visitorId,
            sessionId = session.sessionId,
            events = events.toList(),
            userIdentifier = if (session.isIdentified) session.userId else null,
            userTraits = if (session.isIdentified) session.userTraits else null
        )
    }

    /**
     * Get current buffer size (for testing)
     */
    val size: Int
        get() = events.size
}
