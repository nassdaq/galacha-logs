import type { GalachaConfig, ResolvedConfig, TeardownFn, IdentifyEvent, SessionMetaEvent } from './types';
import { CustomEventType } from './types';
import { SessionManager } from './session';
import { EventBuffer } from './buffer';
import { Transport } from './transport';
import { record } from 'rrweb';
import { startMouseRecorder } from './recorder/mouse';
import { startErrorRecorder } from './recorder/errors';
import { startNetworkRecorder } from './recorder/network';
import { startViewportRecorder } from './recorder/viewport';
import { startConsoleRecorder } from './recorder/console';
import { startScrollRecorder } from './recorder/scroll';
import { startPerformanceRecorder } from './recorder/performance';
import { startRageClickRecorder } from './recorder/rage';
import { now } from './utils';

// ── Singleton state ──

let isInitialized = false;
let session: SessionManager | null = null;
let buffer: EventBuffer | null = null;
let teardowns: TeardownFn[] = [];

/**
 * Initialize the Galacha session recorder.
 *
 * ```ts
 * import { init, identify, stop } from '@galacha/sdk';
 *
 * init({
 *   projectKey: 'pk_live_abc123',
 *   apiUrl: 'https://api.galacha.me', // optional, this is the default
 * });
 *
 * // Optionally identify the user
 * identify('user-42', { plan: 'pro' });
 *
 * // Stop recording when needed
 * stop();
 * ```
 */
export function init(config: GalachaConfig): void {
  if (isInitialized) {
    // Already running — just update identifier/traits if provided
    if (config.identifier && session) {
      identify(config.identifier, config.traits);
    }
    return;
  }

  if (!config.projectKey) {
    console.error('[Galacha] projectKey is required');
    return;
  }

  const resolved: ResolvedConfig = {
    projectKey: config.projectKey,
    apiUrl: config.apiUrl || 'https://api.galacha.me',
    maskInputs: config.maskInputs ?? true,
    flushIntervalMs: config.flushIntervalMs ?? 5_000,
    flushMaxEvents: config.flushMaxEvents ?? 50,
    sessionTimeoutMs: config.sessionTimeoutMs ?? 30 * 60 * 1_000,
    captureNetwork: config.captureNetwork ?? true,
    captureErrors: config.captureErrors ?? true,
    captureConsole: config.captureConsole ?? true,
    sampling: config.sampling,
  };

  // Core services
  session = new SessionManager(resolved.sessionTimeoutMs);
  const transport = new Transport(resolved.apiUrl, resolved.projectKey);
  buffer = new EventBuffer(resolved, session, transport);

  // Start rrweb DOM recorder (handles snapshots, mutations, input, scroll, mouse)
  // Privacy: mask password inputs always, mask [data-private] elements
  const stopRrweb = record({
    emit(event) {
      buffer!.push(event);
    },
    maskAllInputs: false,
    maskInputSelector: 'input[type="password"], [data-private] input, [data-private] textarea, [data-private] select',
    maskTextSelector: '[data-private]',
    blockSelector: '[data-private="block"]',
    sampling: {
      mousemove: resolved.sampling?.mousemove !== false
        ? (resolved.sampling?.mousemove ?? 50)
        : false,
      scroll: resolved.sampling?.scroll ?? 150,
      input: resolved.sampling?.input ?? 'last',
    },
  });
  if (stopRrweb) {
    teardowns.push(stopRrweb);
  }

  // Emit session metadata (browser info, screen size, URL, device details)
  const nav = navigator as Record<string, unknown>;
  const conn = nav.connection as Record<string, unknown> | undefined;
  const sessionMeta: SessionMetaEvent = {
    type: CustomEventType.SessionMeta,
    timestamp: now(),
    userAgent: navigator.userAgent,
    language: navigator.language,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    url: window.location.href,
    referrer: document.referrer,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    colorScheme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    devicePixelRatio: window.devicePixelRatio,
    touchSupport: navigator.maxTouchPoints > 0,
    connectionType: (conn?.effectiveType as string) || 'unknown',
  };
  buffer.push(sessionMeta);

  // Additional custom recorders
  teardowns.push(startMouseRecorder(buffer));
  teardowns.push(startViewportRecorder(buffer));

  if (resolved.captureErrors) {
    teardowns.push(startErrorRecorder(buffer));
  }

  if (resolved.captureNetwork) {
    teardowns.push(startNetworkRecorder(buffer));
  }

  if (resolved.captureConsole) {
    teardowns.push(startConsoleRecorder(buffer));
  }

  // Scroll depth tracking (25%, 50%, 75%, 100%)
  teardowns.push(startScrollRecorder(buffer));

  // Core Web Vitals (LCP, FID, CLS, FCP, TTFB)
  teardowns.push(startPerformanceRecorder(buffer));

  // Rage click detection (frustrated user behavior)
  teardowns.push(startRageClickRecorder(buffer));

  // Flush on page unload
  const onBeforeUnload = () => {
    buffer?.flushBeacon();
  };
  window.addEventListener('beforeunload', onBeforeUnload);
  teardowns.push(() => window.removeEventListener('beforeunload', onBeforeUnload));

  // Auto-identify if identifier provided in config
  if (config.identifier) {
    session.identify(config.identifier, config.traits);
    const identifyEvt: IdentifyEvent = {
      type: CustomEventType.Identify,
      timestamp: now(),
      userId: config.identifier,
      traits: config.traits,
    };
    buffer.push(identifyEvt);
  }

  // Start periodic flush
  buffer.start();

  isInitialized = true;
  console.debug('[Galacha] Recording started', {
    visitorId: session.visitorId,
    sessionId: session.sessionId,
  });
}

/**
 * Associate the current session with a known user.
 */
export function identify(
  userId: string,
  traits?: Record<string, string | number | boolean>,
): void {
  if (!isInitialized || !session || !buffer) {
    console.warn('[Galacha] SDK not initialized. Call init() first.');
    return;
  }

  session.identify(userId, traits);

  // Also emit an identify event so the backend can process it in-band
  const event: IdentifyEvent = {
    type: CustomEventType.Identify,
    timestamp: now(),
    userId,
    traits,
  };
  buffer.push(event);
}

/**
 * Stop all recording and flush remaining events.
 */
export function stop(): void {
  if (!isInitialized) return;

  // Flush remaining events
  buffer?.flush();
  buffer?.stop();

  // Tear down all recorders
  teardowns.forEach((fn) => fn());
  teardowns = [];

  session = null;
  buffer = null;
  isInitialized = false;

  console.debug('[Galacha] Recording stopped');
}

// Re-export types for consumers
export type { GalachaConfig, UserIdentity } from './types';
export { CustomEventType } from './types';
