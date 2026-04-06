package com.galacha.sdk

import kotlinx.coroutines.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.zip.GZIPOutputStream

private const val MAX_RETRIES = 3
private const val RETRY_BASE_MS = 1000L

/**
 * Handles sending event batches to the API
 */
class Transport(
    private val apiUrl: String,
    private val projectKey: String,
    private val client: OkHttpClient = OkHttpClient()
) {
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    /**
     * Send event batch to API
     */
    fun send(batch: EventBatch, callback: (Boolean) -> Unit) {
        scope.launch {
            val result = sendWithRetry(batch, 0)
            withContext(Dispatchers.Main) {
                callback(result)
            }
        }
    }

    /**
     * Send with retry logic and exponential backoff
     */
    private suspend fun sendWithRetry(batch: EventBatch, attempt: Int): Boolean {
        val json = batch.toJson().toString()
        val compressed = compress(json)

        val url = "${apiUrl.trimEnd('/')}/api/v1/events"

        val requestBody = if (compressed != null) {
            compressed.toRequestBody("application/octet-stream".toMediaType())
        } else {
            json.toRequestBody("application/json".toMediaType())
        }

        val request = Request.Builder()
            .url(url)
            .post(requestBody)
            .addHeader("X-API-Key", projectKey)
            .apply {
                if (compressed != null) {
                    addHeader("Content-Encoding", "gzip")
                }
            }
            .build()

        return try {
            val response = client.newCall(request).await()

            if (response.isSuccessful) {
                debugLog("Sent ${batch.events.size} events successfully")
                true
            } else {
                // Client error (except rate limit) - don't retry
                if (response.code in 400..499 && response.code != 429) {
                    warnLog("Client error ${response.code}, not retrying")
                    false
                } else {
                    // Server error or rate limit - retry
                    handleRetry(batch, attempt)
                }
            }
        } catch (e: IOException) {
            // Network error - retry
            handleRetry(batch, attempt)
        }
    }

    private suspend fun handleRetry(batch: EventBatch, attempt: Int): Boolean {
        return if (attempt < MAX_RETRIES - 1) {
            val delay = RETRY_BASE_MS * (1 shl attempt) // Exponential backoff
            debugLog("Retrying in ${delay}ms (attempt ${attempt + 1}/$MAX_RETRIES)")
            delay(delay)
            sendWithRetry(batch, attempt + 1)
        } else {
            warnLog("Failed to send events after $MAX_RETRIES attempts")
            false
        }
    }

    /**
     * Compress data using gzip
     */
    private fun compress(data: String): ByteArray? {
        return try {
            val byteStream = ByteArrayOutputStream()
            GZIPOutputStream(byteStream).use { gzip ->
                gzip.write(data.toByteArray(Charsets.UTF_8))
            }
            byteStream.toByteArray()
        } catch (e: Exception) {
            null
        }
    }

    /**
     * Cancel all pending operations
     */
    fun cancel() {
        scope.cancel()
    }
}

/**
 * Extension to make OkHttp calls suspendable
 */
private suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) {
            cont.resume(response) { response.close() }
        }

        override fun onFailure(call: Call, e: IOException) {
            cont.resumeWithException(e)
        }
    })

    cont.invokeOnCancellation {
        cancel()
    }
}

private fun <T> kotlinx.coroutines.CancellableContinuation<T>.resume(value: T, onCancellation: () -> Unit) {
    invokeOnCancellation { onCancellation() }
    resumeWith(Result.success(value))
}
