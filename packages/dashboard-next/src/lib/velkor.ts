/**
 * Velkor Africa — affiliate tracking client helper.
 *
 * The <script src="https://api.sarufiy.site/v1/velkor.js"> loader is
 * injected from app/layout.tsx. This wrapper exposes a typed API and
 * a "fire once per install" guard for conversion events.
 */

type VelkorQueue = {
  (...args: [string, ...unknown[]]): void;
  q?: unknown[];
};

declare global {
  interface Window {
    velkor?: VelkorQueue;
  }
}

export type TrackPayload = {
  user_id: string;
  [key: string]: unknown;
};

/** Fire an event. Safe to call before the script loads — calls are queued. */
export function track(event: string, payload: TrackPayload): void {
  if (typeof window === "undefined") return;
  if (!window.velkor) {
    const stub = function (this: unknown, ...args: [string, ...unknown[]]) {
      (stub.q = stub.q || []).push(args);
    } as VelkorQueue;
    stub.q = [];
    window.velkor = stub;
  }
  window.velkor("track", event, payload);
}

/**
 * Fire a signup event. The backend dedupes per (brand, user_id, rule)
 * via rule_chain_state, so calling this on every OAuth callback is safe —
 * only the FIRST signup per user creates a conversion.
 */
export function trackSignupOnce(payload: TrackPayload): void {
  track("signup", payload);
}

export function trackLogin(payload: TrackPayload): void {
  track("login", payload);
}
