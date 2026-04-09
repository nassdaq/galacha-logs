/**
 * Galacha React Native SDK - Event Buffer
 * Handles event batching with dual flush triggers (time + count)
 */

import { GalachaEvent, EventBatch, ResolvedConfig } from './types';
import { SessionManager } from './session';
import { Transport } from './transport';
import { debugLog, warnLog } from './utils';

// Maximum events to retain on failed flush (prevents memory issues)
const MAX_RETRY_EVENTS = 100;
const FLUSH_MAX_BYTES = 200_000; // 200KB byte-size flush threshold

export class EventBuffer {
  private events: GalachaEvent[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private config: ResolvedConfig;
  private session: SessionManager;
  private transport: Transport;
  private flushing: boolean = false;
  private estimatedBytes: number = 0;

  constructor(
    config: ResolvedConfig,
    session: SessionManager,
    transport: Transport
  ) {
    this.config = config;
    this.session = session;
    this.transport = transport;
  }

  /**
   * Start periodic flush timer
   */
  start(): void {
    if (this.timer) return;

    // Immediate flush on start for responsiveness
    setTimeout(() => this.flush(), 0);

    // Set up periodic flush
    this.timer = setInterval(() => {
      this.flush();
    }, this.config.flushIntervalMs);

    debugLog('Event buffer started');
  }

  /**
   * Stop the flush timer
   */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    debugLog('Event buffer stopped');
  }

  /**
   * Add event to buffer
   */
  push(event: GalachaEvent): void {
    this.events.push(event);

    // Estimate byte size — frame events carry base64 data
    if ('data' in event && typeof (event as { data?: string }).data === 'string') {
      const dataLen = ((event as { data: string }).data).length;
      this.estimatedBytes += dataLen;
      debugLog(`Frame size: ${Math.round(dataLen / 1024)}KB (total buffer: ${Math.round(this.estimatedBytes / 1024)}KB)`);
    } else {
      this.estimatedBytes += 200;
    }

    debugLog('Event buffered:', event.type);

    // Threshold-based flush (count or bytes)
    if (this.events.length >= this.config.flushMaxEvents || this.estimatedBytes >= FLUSH_MAX_BYTES) {
      debugLog('Buffer threshold reached, flushing');
      this.flush();
    }
  }

  /**
   * Flush events to transport with retry on failure
   */
  async flush(): Promise<void> {
    if (this.events.length === 0 || this.flushing) {
      return;
    }

    this.flushing = true;

    try {
      const batch = this._buildBatch();
      const eventsToSend = [...this.events];
      this.events = [];
      this.estimatedBytes = 0;

      const success = await this.transport.send(batch);

      if (!success) {
        // Re-queue failed events (limited to prevent memory issues)
        const eventsToRetry = eventsToSend.slice(-MAX_RETRY_EVENTS);
        this.events = [...eventsToRetry, ...this.events].slice(-MAX_RETRY_EVENTS);
        warnLog(`Failed to send ${eventsToSend.length} events, ${eventsToRetry.length} re-queued`);
      }
    } finally {
      this.flushing = false;
    }
  }

  /**
   * Immediate flush (bypass timer) - used for app background
   */
  async flushImmediate(): Promise<boolean> {
    if (this.events.length === 0) {
      return true;
    }

    const batch = this._buildBatch();
    const eventsToSend = [...this.events];
    this.events = [];

    const success = await this.transport.sendImmediate(batch);

    if (!success) {
      // Re-queue failed events on immediate flush failure
      const eventsToRetry = eventsToSend.slice(-MAX_RETRY_EVENTS);
      this.events = [...eventsToRetry, ...this.events].slice(-MAX_RETRY_EVENTS);
    }

    return success;
  }

  /**
   * Build event batch for transport
   */
  private _buildBatch(): EventBatch {
    const batch: EventBatch = {
      visitor_id: this.session.visitorId,
      session_id: this.session.sessionId,
      events: [...this.events],
      platform: 'react-native',
    };

    // Include user info if identified
    if (this.session.isIdentified) {
      batch.user_identifier = this.session.userId;
      batch.user_traits = this.session.userTraits;
    }

    return batch;
  }

  /**
   * Get current buffer size (for testing)
   */
  get size(): number {
    return this.events.length;
  }
}
