import type { EventBatch } from './types';
import { compress } from './compress';

const MAX_RETRIES = 3;
const RETRY_BASE_MS = 1000;

export class Transport {
  private apiUrl: string;
  private projectKey: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(apiUrl: string, projectKey: string) {
    // Normalize: strip trailing slash
    this.apiUrl = apiUrl.replace(/\/+$/, '');
    this.projectKey = projectKey;
  }

  /** Send an event batch to the ingest API. Returns true on success.
   *  Non-blocking — queues sends sequentially but never drops batches. */
  async send(batch: EventBatch): Promise<boolean> {
    const json = JSON.stringify(batch);

    // Chain onto queue so sends don't overlap (ordering matters)
    // but callers are not blocked — they fire-and-forget
    const result = new Promise<boolean>((resolve) => {
      this.queue = this.queue.then(async () => {
        resolve(await this.sendWithRetry(json, 0));
      });
    });

    return result;
  }

  private async sendWithRetry(json: string, attempt: number): Promise<boolean> {
    try {
      const { body, compressed } = await compress(json);

      const headers: Record<string, string> = {
        'X-API-Key': this.projectKey,
      };

      if (compressed) {
        headers['Content-Type'] = 'application/octet-stream';
        headers['Content-Encoding'] = 'gzip';
      } else {
        headers['Content-Type'] = 'application/json';
      }

      const url = `${this.apiUrl}/api/v1/events`;

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body,
        keepalive: true, // allow sends during page unload
      });

      if (res.ok) return true;

      // Don't retry 4xx client errors (except 429)
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        console.warn(`[Galacha] Event ingest rejected (${res.status})`);
        return false;
      }

      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        const delay = RETRY_BASE_MS * Math.pow(2, attempt);
        await sleep(delay);
        return this.sendWithRetry(json, attempt + 1);
      }
      console.warn('[Galacha] Failed to send events after retries', err);
      return false;
    }
  }

  /**
   * Best-effort send using sendBeacon (for page unload).
   * Does not support compression or custom headers, so we
   * embed the API key in a query param.
   */
  sendBeacon(batch: EventBatch): boolean {
    if (typeof navigator?.sendBeacon !== 'function') return false;

    const json = JSON.stringify(batch);
    const url = `${this.apiUrl}/api/v1/events?api_key=${encodeURIComponent(this.projectKey)}`;
    const blob = new Blob([json], { type: 'application/json' });

    return navigator.sendBeacon(url, blob);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
