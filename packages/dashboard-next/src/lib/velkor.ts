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
 * Guards so the browser doesn't send a `signup` event every time the
 * user revisits /auth/callback on a returning login.
 */
const SEEN_KEY = "velkor_signup_fired";

export function trackSignupOnce(payload: TrackPayload): void {
  if (typeof window === "undefined") return;
  try {
    if (localStorage.getItem(SEEN_KEY)) return;
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* private mode — fire anyway, deduped server-side by idempotency key */
  }
  track("signup", payload);
}

export function trackLogin(payload: TrackPayload): void {
  track("login", payload);
}
