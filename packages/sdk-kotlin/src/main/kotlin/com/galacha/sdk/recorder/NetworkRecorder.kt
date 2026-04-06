package com.galacha.sdk.recorder

import com.galacha.sdk.*
import okhttp3.Interceptor
import okhttp3.Response

/**
 * OkHttp interceptor that records network requests
 */
class GalachaInterceptor(
    private val buffer: EventBuffer,
    private val apiUrl: String
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val url = request.url.toString()

        // Skip our own API calls
        if (url.contains(apiUrl)) {
            return chain.proceed(request)
        }

        val startTime = now()

        return try {
            val response = chain.proceed(request)
            val duration = (now() - startTime).toInt()

            val event = NetworkRequestEvent(
                method = request.method.uppercase(),
                url = truncateUrl(url),
                status = response.code,
                duration = duration,
                requestSize = request.body?.contentLength()?.toInt(),
                responseSize = response.body?.contentLength()?.toInt()
            )
            buffer.push(event)

            debugLog("Network request:", request.method, url, response.code, "${duration}ms")

            response
        } catch (e: Exception) {
            val duration = (now() - startTime).toInt()

            val event = NetworkRequestEvent(
                method = request.method.uppercase(),
                url = truncateUrl(url),
                status = 0, // 0 indicates network error
                duration = duration
            )
            buffer.push(event)

            debugLog("Network request failed:", request.method, url, "${duration}ms")

            throw e
        }
    }
}

/**
 * Network recorder mixin for manual recording
 */
class NetworkRecorderMixin(
    private val buffer: EventBuffer,
    private val apiUrl: String
) {
    /**
     * Record a network request manually
     */
    fun recordRequest(
        method: String,
        url: String,
        status: Int,
        duration: Int,
        requestSize: Int? = null,
        responseSize: Int? = null
    ) {
        // Skip our own API calls
        if (url.contains(apiUrl)) return

        val event = NetworkRequestEvent(
            method = method.uppercase(),
            url = truncateUrl(url),
            status = status,
            duration = duration,
            requestSize = requestSize,
            responseSize = responseSize
        )
        buffer.push(event)

        debugLog("Network request:", method, url, status, "${duration}ms")
    }
}
