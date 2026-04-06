package com.galacha.sdk.recorder

import com.galacha.sdk.*
import java.io.PrintWriter
import java.io.StringWriter

/**
 * Records uncaught exceptions
 */
class ErrorRecorder(
    private val buffer: EventBuffer
) : Thread.UncaughtExceptionHandler {

    private var previousHandler: Thread.UncaughtExceptionHandler? = null
    private var started = false

    /**
     * Start recording errors
     */
    fun start() {
        if (started) return

        previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler(this)

        started = true
        debugLog("Error recorder started")
    }

    /**
     * Stop recording errors
     */
    fun stop() {
        if (!started) return

        Thread.setDefaultUncaughtExceptionHandler(previousHandler)
        previousHandler = null
        started = false

        debugLog("Error recorder stopped")
    }

    override fun uncaughtException(thread: Thread, throwable: Throwable) {
        debugLog("Captured uncaught exception:", throwable.message)

        val event = ErrorEvent(
            message = throwable.message ?: "Unknown error",
            source = throwable.javaClass.name,
            stack = getStackTrace(throwable)
        )
        buffer.push(event)

        // Flush immediately
        buffer.flushImmediate { }

        // Call previous handler
        previousHandler?.uncaughtException(thread, throwable)
    }

    /**
     * Record an error manually
     */
    fun recordError(throwable: Throwable) {
        debugLog("Recording error:", throwable.message)

        val event = ErrorEvent(
            message = throwable.message ?: "Unknown error",
            source = throwable.javaClass.name,
            stack = getStackTrace(throwable)
        )
        buffer.push(event)
    }

    /**
     * Record an error with a custom message
     */
    fun recordError(message: String, source: String? = null) {
        debugLog("Recording error:", message)

        val event = ErrorEvent(
            message = message,
            source = source,
            stack = Thread.currentThread().stackTrace.joinToString("\n") { it.toString() }
        )
        buffer.push(event)
    }

    private fun getStackTrace(throwable: Throwable): String {
        val sw = StringWriter()
        val pw = PrintWriter(sw)
        throwable.printStackTrace(pw)
        return sw.toString()
    }
}
