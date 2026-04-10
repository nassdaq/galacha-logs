/**
 * Galacha React Native SDK - Event Buffer
 * Handles event batching with dual flush triggers (time + count).
 * Screen frames are uploaded separately as binary and replaced with frame_ref.
 */

import { GalachaEvent, EventBatch, ResolvedConfig } from './types';
import { SessionManager } from './session';
import { Transport } from './transport';
import { debugLog, warnLog } from './utils';

const MAX_RETRY_EVENTS = 50;
const FLUSH_MAX_BYTES = 100_000;
const MAX_BUFFER_EVENTS = 200;
const FRAME_UPLOAD_TIMEOUT_MS = 4000;
const FLUSH_TIMEOUT_MS = 15000; // if flush takes >15s, give up and reset
const FLUSH_STALE_MS = 30000; // if flushing flag stuck >30s, force-reset

export class EventBuffer {
  private events: GalachaEvent[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private config: ResolvedConfig;
  private session: SessionManager;
  private transport: Transport;
  private flushing: boolean = false;
  private flushStartedAt: number = 0;
  private estimatedBytes: number = 0;

  constructor(config: ResolvedConfig, session: SessionManager, transport: Transport) {
    this.config = config;
    this.session = session;
    this.transport = transport;
  }

  start(): void {
    if (this.timer) return;
    setTimeout(() => this.flush(), 0);
    this.timer = setInterval(() => this.flush(), this.config.flushIntervalMs);
    debugLog('Event buffer started');
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    debugLog('Event buffer stopped');
  }

  push(event: GalachaEvent): void {
    // Hard cap to prevent memory issues when flush is stuck
    if (this.events.length >= MAX_BUFFER_EVENTS) {
      this.events.splice(0, 10);
      this.estimatedBytes = Math.max(0, this.estimatedBytes - 10000);
      warnLog(`Buffer overflow, dropped 10 oldest events`);
    }

    this.events.push(event);

    if ('data' in event && typeof (event as { data?: string }).data === 'string') {
      this.estimatedBytes += ((event as { data: string }).data).length;
    } else {
      this.estimatedBytes += 200;
    }

    if (this.events.length >= this.config.flushMaxEvents || this.estimatedBytes >= FLUSH_MAX_BYTES) {
      this.flush();
    }
  }

  async flush(): Promise<void> {
    if (this.events.length === 0) return;

    // Stale flush recovery — if flushing has been stuck for too long, force-reset
    if (this.flushing) {
      if (Date.now() - this.flushStartedAt > FLUSH_STALE_MS) {
        warnLog('Flush stale, force-resetting');
        this.flushing = false;
      } else {
        return;
      }
    }

    this.flushing = true;
    this.flushStartedAt = Date.now();

    try {
      const eventsToSend = [...this.events];
      this.events = [];
      this.estimatedBytes = 0;

      // Wrap the entire flush in a timeout
      const success = await Promise.race([
        this._doFlush(eventsToSend),
        new Promise<boolean>((resolve) => setTimeout(() => {
          warnLog('Flush timed out after 15s');
          resolve(false);
        }, FLUSH_TIMEOUT_MS)),
      ]);

      if (!success) {
        // Re-queue a small portion of failed events (drop frames to save memory)
        const nonFrameEvents = eventsToSend.filter(ev => {
          const t = (ev as unknown as Record<string, unknown>).type as string;
          return t !== 'screen_snapshot' && t !== 'screen_diff';
        });
        const toRetry = nonFrameEvents.slice(-MAX_RETRY_EVENTS);
        this.events = [...toRetry, ...this.events].slice(-MAX_RETRY_EVENTS);
        this.estimatedBytes = this.events.length * 200;
      }
    } catch (err) {
      warnLog('Flush error:', err);
    } finally {
      this.flushing = false;
    }
  }

  private async _doFlush(eventsToSend: GalachaEvent[]): Promise<boolean> {
    const processedEvents = await this._extractFrames(eventsToSend);
    const batch = this._buildBatch(processedEvents);
    return this.transport.send(batch);
  }

  async flushImmediate(): Promise<boolean> {
    if (this.events.length === 0) return true;
    const eventsToSend = [...this.events];
    this.events = [];
    this.estimatedBytes = 0;
    const processedEvents = await this._extractFrames(eventsToSend);
    const batch = this._buildBatch(processedEvents);
    return this.transport.sendImmediate(batch);
  }

  /**
   * Extract base64 frame data, upload to frame endpoint (with timeout),
   * replace with frame_ref. Falls back to inline data if upload fails.
   */
  private async _extractFrames(events: GalachaEvent[]): Promise<GalachaEvent[]> {
    const sessionId = this.session.sessionId;
    const results: GalachaEvent[] = [];

    for (const event of events) {
      const ev = event as unknown as Record<string, unknown>;
      const type = ev.type as string;

      if ((type === 'screen_snapshot' || type === 'screen_diff') && typeof ev.data === 'string' && ev.data) {
        try {
          const format = (ev.format as string) || 'jpeg';
          const frameRef = await Promise.race([
            this.transport.uploadFrame(sessionId, ev.data as string, format),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), FRAME_UPLOAD_TIMEOUT_MS)),
          ]);

          if (frameRef) {
            const { data: _removed, ...rest } = ev;
            results.push({ ...rest, frame_ref: frameRef } as unknown as GalachaEvent);
            debugLog(`Frame uploaded: ${frameRef}`);
            continue;
          }
        } catch {
          // Upload failed — keep inline data
        }
      }

      results.push(event);
    }

    return results;
  }

  private _buildBatch(events: GalachaEvent[]): EventBatch {
    const batch: EventBatch = {
      visitor_id: this.session.visitorId,
      session_id: this.session.sessionId,
      events,
      platform: 'react-native',
    };
    if (this.session.isIdentified) {
      batch.user_identifier = this.session.userId;
      batch.user_traits = this.session.userTraits;
    }
    return batch;
  }

  get size(): number { return this.events.length; }
}
