/**
 * Galacha React Native SDK - Transport Layer
 * Handles API communication with retries and exponential backoff
 */

import { EventBatch } from './types';
import { compress } from './compress';
import { sleep, debugLog, warnLog } from './utils';

const MAX_RETRIES = 3;
const RETRY_BASE_MS = 1000;

export class Transport {
  private apiUrl: string;
  private projectKey: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(apiUrl: string, projectKey: string) {
    // Normalize URL (remove trailing slash)
    this.apiUrl = apiUrl.replace(/\/$/, '');
    this.projectKey = projectKey;
  }

  /**
   * Send event batch to API (non-blocking, queued)
   */
  send(batch: EventBatch): Promise<boolean> {
    // Chain onto queue to ensure sequential delivery
    const result = this.queue.then(() => this._sendWithRetry(batch, 0));
    this.queue = result.then(() => {}).catch(() => {});
    return result;
  }

  /**
   * Send with retry logic and exponential backoff
   */
  private async _sendWithRetry(
    batch: EventBatch,
    attempt: number
  ): Promise<boolean> {
    const json = JSON.stringify(batch);
    const { body, compressed } = compress(json);

    const url = `${this.apiUrl}/api/v1/events`;
    const headers: Record<string, string> = {
      'X-API-Key': this.projectKey,
    };

    if (compressed) {
      headers['Content-Type'] = 'application/octet-stream';
      headers['Content-Encoding'] = 'gzip';
    } else {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: body as string | Uint8Array,
      });

      if (response.ok) {
        debugLog(`Sent ${batch.events.length} events successfully`);
        return true;
      }

      // Handle different error types
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        // Client error (except rate limit) - don't retry
        warnLog(`Client error ${response.status}, not retrying`);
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
      // Network error - retry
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
