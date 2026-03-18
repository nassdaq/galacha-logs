import type { GalachaEvent, EventBatch, ResolvedConfig } from './types';
import type { SessionManager } from './session';
import type { Transport } from './transport';

export class EventBuffer {
  private events: GalachaEvent[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private config: ResolvedConfig;
  private session: SessionManager;
  private transport: Transport;

  constructor(config: ResolvedConfig, session: SessionManager, transport: Transport) {
    this.config = config;
    this.session = session;
    this.transport = transport;
  }

  /** Start the periodic flush timer. Flushes immediately on first call. */
  start(): void {
    if (this.timer) return;
    // Flush immediately — don't make the user wait for the first interval
    setTimeout(() => this.flush(), 0);
    this.timer = setInterval(() => this.flush(), this.config.flushIntervalMs);
  }

  /** Stop the periodic flush timer */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Push an event into the buffer. Triggers flush if threshold reached. */
  push(event: GalachaEvent): void {
    this.events.push(event);
    if (this.events.length >= this.config.flushMaxEvents) {
      this.flush();
    }
  }

  /** Flush all buffered events via the transport */
  flush(): void {
    if (this.events.length === 0) return;

    const batch = this.buildBatch();
    this.events = [];

    // Fire-and-forget; transport handles retries internally
    this.transport.send(batch).catch(() => {
      // Already logged inside transport
    });
  }

  /**
   * Best-effort flush via sendBeacon (for page unload).
   * Synchronous — suitable for beforeunload / visibilitychange.
   */
  flushBeacon(): void {
    if (this.events.length === 0) return;

    const batch = this.buildBatch();
    this.events = [];

    this.transport.sendBeacon(batch);
  }

  private buildBatch(): EventBatch {
    const batch: EventBatch = {
      visitor_id: this.session.visitorId,
      session_id: this.session.sessionId,
      events: this.events,
    };

    if (this.session.userId) {
      batch.user_identifier = this.session.userId;
    }
    if (this.session.userTraits) {
      batch.user_traits = this.session.userTraits;
    }

    return batch;
  }
}
