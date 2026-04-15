"use client";

/**
 * @galacha/react
 *
 * React + Next.js bindings for the Galacha session replay SDK.
 *
 * Design notes:
 *   - The SDK bootstrap is a module-level singleton (`bootGalacha`). It runs
 *     exactly once per window, regardless of how many Providers mount, React
 *     StrictMode double-invokes, or HMR reloads.
 *   - Provider useEffect only *subscribes* to the singleton's state, never
 *     re-triggers init.
 *   - Script load uses both `onload` and a short polling fallback so we don't
 *     get stuck waiting on adblocked/cached weirdness.
 */

import * as React from "react";

// ── Types ─────────────────────────────────────────────────────────────────

export interface GalachaConfig {
  /** Project key from the Galacha dashboard. Required. */
  projectKey: string;
  /** API endpoint. Defaults to https://api.galacha.me */
  apiUrl?: string;
  /** Override the CDN path. Leave unset in production. */
  sdkUrl?: string;
  /** Disable recording entirely (e.g. in test environments). */
  disabled?: boolean;
  /** Print loader + init diagnostics to the console. */
  debug?: boolean;
  /** Mask all `<input>` / `<textarea>` values. Default true. */
  maskInputs?: boolean;
  /** Capture `console.log/warn/error`. Default true. */
  captureConsole?: boolean;
  /** Capture `fetch` / XHR. Default true. */
  captureNetwork?: boolean;
  /** Capture unhandled errors. Default true. */
  captureErrors?: boolean;
  /** Event buffer flush cadence. Default 5000ms. */
  flushIntervalMs?: number;
  /** Forced flush after this many buffered events. Default 50. */
  flushMaxEvents?: number;
  /** Idle ms before a new session starts. Default 30min. */
  sessionTimeoutMs?: number;
}

export interface GalachaTraits {
  [key: string]: string | number | boolean | undefined;
}

export interface GalachaWindowApi {
  init: (config: GalachaConfig) => void;
  identify: (userId: string, traits?: GalachaTraits) => void;
  stop: () => void;
  isReady?: () => boolean;
  getSessionId?: () => string | null;
  getVisitorId?: () => string | null;
}

declare global {
  interface Window {
    Galacha?: GalachaWindowApi;
    __galachaBoot?: GalachaBootState;
  }
}

export interface GalachaContextValue {
  /** True once the CDN script loaded AND `Galacha.init()` has been called. */
  ready: boolean;
  /** Attach a user identity to the current + future sessions. */
  identify: (userId: string, traits?: GalachaTraits) => void;
  /** Stop recording and flush buffered events. */
  stop: () => void;
  /** Current session ID, if available. */
  sessionId: string | null;
  /** Persistent anonymous visitor ID. */
  visitorId: string | null;
}

const GalachaContext = React.createContext<GalachaContextValue | null>(null);

const DEFAULT_SDK_URL = "https://sdk.galacha.me/sdk/latest/galacha.umd.js";

// ── Singleton boot state ──────────────────────────────────────────────────

interface GalachaBootState {
  status: "idle" | "loading" | "ready" | "error";
  config: GalachaConfig | null;
  pendingIdentity: { userId: string; traits?: GalachaTraits } | null;
  listeners: Set<() => void>;
  error?: string;
}

function getBootState(): GalachaBootState {
  if (typeof window === "undefined") {
    // Never reached in real code — this file carries "use client" and
    // every consumer is wrapped in useEffect, but be defensive.
    return {
      status: "idle",
      config: null,
      pendingIdentity: null,
      listeners: new Set(),
    };
  }
  if (!window.__galachaBoot) {
    window.__galachaBoot = {
      status: "idle",
      config: null,
      pendingIdentity: null,
      listeners: new Set(),
    };
  }
  return window.__galachaBoot;
}

function notify() {
  const state = getBootState();
  state.listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore listener errors */
    }
  });
}

function log(debug: boolean, ...args: unknown[]) {
  if (debug && typeof console !== "undefined") {
    // eslint-disable-next-line no-console
    console.log("[galacha/react]", ...args);
  }
}

/**
 * Inject the SDK `<script>` exactly once. Resolves when `window.Galacha` is
 * usable. Uses onload + a 50ms poll fallback so weird cached scripts that
 * execute before onload fires still work.
 */
function loadSdkScript(sdkUrl: string, debug: boolean): Promise<void> {
  if (typeof window === "undefined")
    return Promise.reject(new Error("ssr"));

  if (window.Galacha) return Promise.resolve();

  const existing = document.querySelector<HTMLScriptElement>(
    'script[data-galacha-sdk="true"]',
  );

  return new Promise((resolve, reject) => {
    const settle = () => {
      if (window.Galacha) {
        resolve();
        return true;
      }
      return false;
    };

    // Short-interval polling for `window.Galacha` — survives cases where
    // the script is cached and runs before onload fires.
    let pollTries = 0;
    const poll = window.setInterval(() => {
      pollTries += 1;
      if (settle()) {
        window.clearInterval(poll);
      } else if (pollTries > 60) {
        // ~3s total
        window.clearInterval(poll);
      }
    }, 50);

    if (existing) {
      log(debug, "script tag already present, waiting for load");
      existing.addEventListener("load", () => {
        window.clearInterval(poll);
        if (settle()) return;
        reject(new Error("Galacha SDK script loaded but window.Galacha missing"));
      });
      existing.addEventListener("error", () => {
        window.clearInterval(poll);
        reject(new Error("Galacha SDK script failed to load"));
      });
      return;
    }

    const s = document.createElement("script");
    s.src = sdkUrl;
    s.async = true;
    s.crossOrigin = "anonymous";
    s.dataset.galachaSdk = "true";
    s.onload = () => {
      log(debug, "script onload");
      window.clearInterval(poll);
      if (settle()) return;
      reject(new Error("Galacha SDK loaded but window.Galacha missing"));
    };
    s.onerror = () => {
      log(debug, "script onerror", sdkUrl);
      window.clearInterval(poll);
      reject(new Error("Galacha SDK failed to load from " + sdkUrl));
    };
    document.head.appendChild(s);
    log(debug, "script injected", sdkUrl);
  });
}

/**
 * Boot Galacha. Idempotent — runs real work only the first time. Subsequent
 * calls merge new config silently (first-mount wins on key fields).
 */
function bootGalacha(config: GalachaConfig): void {
  if (typeof window === "undefined") return;
  const state = getBootState();
  const debug = !!config.debug;

  if (state.status === "ready" || state.status === "loading") {
    log(debug, "boot already " + state.status + ", skipping");
    return;
  }
  if (state.status === "error") {
    log(debug, "previous boot errored, retrying");
  }

  if (config.disabled) {
    log(debug, "disabled");
    return;
  }
  if (!config.projectKey) {
    // eslint-disable-next-line no-console
    console.error("[galacha/react] projectKey is required");
    state.status = "error";
    state.error = "missing projectKey";
    notify();
    return;
  }

  state.status = "loading";
  state.config = config;
  notify();

  const sdkUrl = config.sdkUrl ?? DEFAULT_SDK_URL;
  log(debug, "booting", { sdkUrl, projectKey: config.projectKey.slice(0, 12) + "…" });

  loadSdkScript(sdkUrl, debug)
    .then(() => {
      const api = window.Galacha;
      if (!api || typeof api.init !== "function") {
        throw new Error("window.Galacha.init missing after script load");
      }
      const { projectKey, ...rest } = config;
      api.init({ projectKey, ...rest });
      log(debug, "init called. isReady:", api.isReady?.());
      state.status = "ready";
      notify();

      // Drain any buffered identify
      const pending = state.pendingIdentity;
      if (pending) {
        try {
          api.identify(pending.userId, pending.traits);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn("[galacha/react] pending identify failed", err);
        }
        state.pendingIdentity = null;
      }
    })
    .catch((err) => {
      // eslint-disable-next-line no-console
      console.error("[galacha/react] boot failed", err);
      state.status = "error";
      state.error = err?.message ?? "boot failed";
      notify();
    });
}

// ── Provider ──────────────────────────────────────────────────────────────

export interface GalachaProviderProps extends GalachaConfig {
  children: React.ReactNode;
}

export function GalachaProvider({
  children,
  ...config
}: GalachaProviderProps) {
  const [, forceRender] = React.useReducer((x) => x + 1, 0);
  const stateRef = React.useRef<GalachaBootState | null>(null);

  // Fire boot once on mount. The bootGalacha function itself is idempotent,
  // so StrictMode double-invoke and HMR remounts are harmless.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const state = getBootState();
    stateRef.current = state;

    // Subscribe to state changes so React re-renders when status flips.
    const listener = () => forceRender();
    state.listeners.add(listener);

    bootGalacha(config);

    return () => {
      state.listeners.delete(listener);
    };
    // We intentionally only run this on first mount. Changing any config
    // field at runtime does not re-init the SDK — remount the Provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const identify = React.useCallback(
    (userId: string, traits?: GalachaTraits) => {
      if (typeof window === "undefined") return;
      const api = window.Galacha;
      if (api?.identify) {
        try {
          api.identify(String(userId), traits);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn("[galacha/react] identify failed", err);
        }
      } else {
        const state = getBootState();
        state.pendingIdentity = { userId: String(userId), traits };
      }
    },
    [],
  );

  const stop = React.useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      window.Galacha?.stop?.();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn("[galacha/react] stop failed", err);
    }
  }, []);

  const state = stateRef.current ?? getBootState();
  const ready = state.status === "ready";
  const sessionId =
    typeof window !== "undefined" && ready
      ? window.Galacha?.getSessionId?.() ?? null
      : null;
  const visitorId =
    typeof window !== "undefined" && ready
      ? window.Galacha?.getVisitorId?.() ?? null
      : null;

  const value = React.useMemo<GalachaContextValue>(
    () => ({ ready, identify, stop, sessionId, visitorId }),
    [ready, identify, stop, sessionId, visitorId],
  );

  return (
    <GalachaContext.Provider value={value}>{children}</GalachaContext.Provider>
  );
}

// ── Hooks ─────────────────────────────────────────────────────────────────

export function useGalacha(): GalachaContextValue {
  const ctx = React.useContext(GalachaContext);
  if (!ctx) {
    throw new Error(
      "[galacha/react] useGalacha must be used inside <GalachaProvider>",
    );
  }
  return ctx;
}

export function useIdentify(
  userId: string | null | undefined,
  traits?: GalachaTraits,
) {
  const { identify, ready } = useGalacha();

  const traitsKey = React.useMemo(
    () => (traits ? JSON.stringify(traits) : ""),
    [traits],
  );

  React.useEffect(() => {
    if (!userId) return;
    identify(userId, traits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, traitsKey, ready]);
}

// ── <PrivateBlock> ────────────────────────────────────────────────────────

export interface PrivateBlockProps {
  as?: keyof React.JSX.IntrinsicElements;
  block?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

export function PrivateBlock({
  as: Tag = "div",
  block = false,
  className,
  style,
  children,
}: PrivateBlockProps) {
  const TagEl = Tag as unknown as React.ElementType;
  return (
    <TagEl
      data-private={block ? "block" : "true"}
      className={className}
      style={style}
    >
      {children}
    </TagEl>
  );
}
