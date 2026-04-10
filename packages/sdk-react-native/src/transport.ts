/**
 * Galacha React Native SDK - Transport Layer
 * Handles API communication with retries, gzip compression, and frame uploads
 */

import { EventBatch } from './types';
import { compress } from './compress';
import { sleep, debugLog, warnLog } from './utils';

const MAX_RETRIES = 3;
const RETRY_BASE_MS = 1000;

// Convert base64 string to Uint8Array
function base64ToBytes(base64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) lookup[chars.charCodeAt(i)] = i;

  const len = base64.length;
  let bufLen = (len * 3) >> 2;
  if (base64[len - 1] === '=') bufLen--;
  if (base64[len - 2] === '=') bufLen--;

  const bytes = new Uint8Array(bufLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const e1 = lookup[base64.charCodeAt(i)];
    const e2 = lookup[base64.charCodeAt(i + 1)];
    const e3 = lookup[base64.charCodeAt(i + 2)];
    const e4 = lookup[base64.charCodeAt(i + 3)];
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (p < bufLen) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (p < bufLen) bytes[p++] = ((e3 & 3) << 6) | e4;
  }
  return bytes;
}

export class Transport {
  private apiUrl: string;
  private projectKey: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(apiUrl: string, projectKey: string) {
    this.apiUrl = apiUrl.replace(/\/$/, '');
    this.projectKey = projectKey;
  }

  /**
   * Send event batch to API (non-blocking, queued)
   */
  send(batch: EventBatch): Promise<boolean> {
    const result = this.queue.then(() => this._sendWithRetry(batch, 0));
    this.queue = result.then(() => {}).catch(() => {});
    return result;
  }

  /**
   * Upload a screen frame as binary, returns frame_ref filename or null on failure.
   */
  async uploadFrame(sessionId: string, base64Data: string, format: string): Promise<string | null> {
    const url = `${this.apiUrl}/api/v1/sessions/${sessionId}/frames`;
    const contentType = format === 'png' ? 'image/png' : 'image/jpeg';

    try {
      const bytes = base64ToBytes(base64Data);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'X-API-Key': this.projectKey,
          'Content-Type': contentType,
        },
        body: bytes,
      });

      if (response.ok) {
        const result = await response.json();
        return (result as { frame_ref: string }).frame_ref || null;
      }

      debugLog(`Frame upload failed: ${response.status}`);
      return null;
    } catch (error) {
      debugLog('Frame upload error:', error);
      return null;
    }
  }

  /**
   * Send with retry logic and exponential backoff
   */
  private async _sendWithRetry(
    batch: EventBatch,
    attempt: number
  ): Promise<boolean> {
    const json = JSON.stringify(batch);

    const url = `${this.apiUrl}/api/v1/events`;
    const headers: Record<string, string> = {
      'X-API-Key': this.projectKey,
      'Content-Type': 'application/json',
    };

    // Send as plain JSON — React Native fetch doesn't reliably handle
    // Uint8Array bodies for gzip. Frame data is uploaded separately as binary.

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: json,
      });

      if (response.ok) {
        debugLog(`Sent ${batch.events.length} events (${json.length} bytes)`);
        return true;
      }

      // Client error (except rate limit) - don't retry
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        const errBody = await response.text().catch(() => '');
        warnLog(`Client error ${response.status}: ${errBody}`);
        return false;
      }

      // Server error or rate limit - retry
      if (attempt < MAX_RETRIES - 1) {
        const delay = RETRY_BASE_MS * Math.pow(2, attempt);
        debugLog(`Retrying in ${delay}ms (attempt ${attempt + 1}/${MAX_RETRIES})`);
        await sleep(delay);
        return this._sendWithRetry(batch, attempt + 1);
      }

      warnLog(`Failed to send events after ${MAX_RETRIES} attempts`);
      return false;
    } catch (error) {
      if (attempt < MAX_RETRIES - 1) {
        const delay = RETRY_BASE_MS * Math.pow(2, attempt);
        debugLog(`Network error, retrying in ${delay}ms`);
        await sleep(delay);
        return this._sendWithRetry(batch, attempt + 1);
      }

      warnLog('Network error, exhausted retries:', error);
      return false;
    }
  }

  /**
   * Immediate send (bypass queue) - used for urgent flushes
   */
  async sendImmediate(batch: EventBatch): Promise<boolean> {
    return this._sendWithRetry(batch, 0);
  }
}
