"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { api } from "@/lib/api";
import type { SessionDetail } from "@/lib/types";
import { isRrwebEvent } from "@/lib/types";
import { MobileReplayPlayer } from "@/components/MobileReplayPlayer";

// Replayer type from @rrweb/replay (imported dynamically to avoid SSR)
type ReplayerInstance = {
  play: (timeOffset?: number) => void;
  pause: (timeOffset?: number) => void;
  getCurrentTime: () => number;
  getMetaData: () => { startTime: number; endTime: number; totalTime: number };
  setConfig: (config: Record<string, unknown>) => void;
  on: (event: string, handler: (...args: unknown[]) => void) => ReplayerInstance;
  destroy: () => void;
  wrapper: HTMLElement;
};

interface MetadataEvent {
  type: string;
  timestamp: number;
  [key: string]: unknown;
}

interface ClickEvent extends MetadataEvent {
  type: "mouse_click_detail";
  x: number;
  y: number;
  target?: string;
}

interface SessionMetaEvent extends MetadataEvent {
  type: "session_meta";
  url?: string;
  userAgent?: string;
  screenWidth?: number;
  screenHeight?: number;
  devicePixelRatio?: number;
  language?: string;
  timezone?: string;
  colorScheme?: string;
  connectionType?: string;
  touchSupport?: boolean;
  country?: string;
  city?: string;
  country_code?: string;
}

type SidebarTab = "activity" | "network" | "console" | "clicks";

interface Props {
  sessionId: string;
  /** Pre-loaded from server component — skips client-side fetch */
  preloadedDetail?: SessionDetail | null;
  preloadedRrwebEvents?: unknown[];
  preloadedMetadataEvents?: MetadataEvent[];
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatTime(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

function parseUserAgent(ua: string): { browser: string; os: string } {
  let browser = "Unknown";
  let os = "Unknown";
  if (ua.includes("Edg")) browser = "Edge";
  else if (ua.includes("Chrome")) browser = "Chrome";
  else if (ua.includes("Firefox")) browser = "Firefox";
  else if (ua.includes("Safari")) browser = "Safari";
  if (ua.includes("Windows")) os = "Windows";
  else if (ua.includes("Mac OS")) os = "macOS";
  else if (ua.includes("Linux")) os = "Linux";
  else if (ua.includes("Android")) os = "Android";
  else if (ua.includes("iPhone") || ua.includes("iPad")) os = "iOS";
  return { browser, os };
}

/** Parse rgb/rgba string and determine if it's a light color (luminance > 0.5) */
function isLightColor(color: string): boolean {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return true; // default to light if unparseable
  const r = parseInt(match[1]) / 255;
  const g = parseInt(match[2]) / 255;
  const b = parseInt(match[3]) / 255;
  // Relative luminance (sRGB)
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4;
}

function splitEvents(allEvents: unknown[]) {
  const rrweb: unknown[] = [];
  const metadata: MetadataEvent[] = [];
  for (const event of allEvents) {
    if (isRrwebEvent(event)) {
      rrweb.push(event);
    } else if (typeof event === "object" && event !== null && "type" in event) {
      metadata.push(event as MetadataEvent);
    }
  }
  return { rrweb, metadata };
}

/** Calculate time tick positions for the timeline */
function getTimeTicks(totalMs: number): number[] {
  if (totalMs <= 0) return [];
  const totalSec = totalMs / 1000;
  let interval: number;
  if (totalSec < 60) interval = 10;
  else if (totalSec < 300) interval = 30;
  else if (totalSec < 600) interval = 60;
  else interval = 120;

  const ticks: number[] = [];
  for (let t = interval; t * 1000 < totalMs; t += interval) {
    ticks.push(t * 1000);
  }
  return ticks;
}

// Inactivity threshold (ms) — if no rrweb events for this long, speed up to 16x
const INACTIVE_THRESHOLD = 1500;
const SKIP_SPEED = 16;

// ── Segment cache (in-memory + sessionStorage) ──
// In-memory cache for instant access, sessionStorage for persistence across navigation.
const CACHE_PREFIX = "galacha_seg_";
const CACHE_MAX_AGE = 30 * 60 * 1000; // 30 minutes

// In-memory cache — survives client-side navigation (SPA), much faster than sessionStorage
const memoryCache = new Map<string, unknown[]>();

// Inflight fetch dedup — prevents multiple fetches for same session
const inflightFetches = new Map<string, Promise<unknown[]>>();

function getCachedSegments(sessionId: string): unknown[] | null {
  // 1. Check in-memory first (fastest)
  const mem = memoryCache.get(sessionId);
  if (mem) return mem;

  // 2. Check sessionStorage (persists across hard navigations)
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + sessionId);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_MAX_AGE) {
      sessionStorage.removeItem(CACHE_PREFIX + sessionId);
      return null;
    }
    // Promote to memory cache
    memoryCache.set(sessionId, data);
    return data;
  } catch {
    return null;
  }
}

function setCachedSegments(sessionId: string, data: unknown[]) {
  // Always set in-memory
  memoryCache.set(sessionId, data);

  try {
    // Limit sessionStorage cache — evict oldest if >5 sessions
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    if (keys.length >= 5) {
      let oldest = { key: keys[0], ts: Infinity };
      for (const k of keys) {
        try {
          const { ts } = JSON.parse(sessionStorage.getItem(k) || "{}");
          if (ts < oldest.ts) oldest = { key: k, ts };
        } catch { /* skip */ }
      }
      sessionStorage.removeItem(oldest.key);
    }
    sessionStorage.setItem(CACHE_PREFIX + sessionId, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Storage full — in-memory cache still works
  }
}

/** Prefetch segment data for a session (called from session list on hover/visible).
 *  Deduplicates concurrent fetches and caches the result. */
export function prefetchSegments(sessionId: string): void {
  if (typeof window === "undefined") return;

  // Already cached
  if (memoryCache.has(sessionId)) return;
  if (getCachedSegments(sessionId)) return;

  // Already fetching
  if (inflightFetches.has(sessionId)) return;

  // Get auth token from localStorage
  const token = localStorage.getItem("galacha_token");
  if (!token) return;

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";
  const promise = fetch(`${apiBase}/sessions/${sessionId}/segments`, {
    headers: { Authorization: `Bearer ${token}` },
  })
    .then((r) => (r.ok ? r.json() : []))
    .then((data: unknown[]) => {
      if (data.length > 0) setCachedSegments(sessionId, data);
      inflightFetches.delete(sessionId);
      return data;
    })
    .catch(() => {
      inflightFetches.delete(sessionId);
      return [] as unknown[];
    });

  inflightFetches.set(sessionId, promise);
}

export default function ReplayPlayer({
  sessionId,
  preloadedDetail,
  preloadedRrwebEvents,
  preloadedMetadataEvents,
}: Props) {
  const hasPreloadedDetail = !!preloadedDetail;
  const hasPreloadedEvents = !!(preloadedRrwebEvents && preloadedRrwebEvents.length > 0);
  const [sessionDetail, setSessionDetail] = useState<SessionDetail | null>(preloadedDetail ?? null);
  const [loading, setLoading] = useState(!hasPreloadedDetail);
  const [error, setError] = useState("");
  const [creditBlocked, setCreditBlocked] = useState(false);
  const [creditInfo, setCreditInfo] = useState<{ credits: number; remaining: number; used: number } | null>(null);
  const [rrwebEvents, setRrwebEvents] = useState<unknown[]>(preloadedRrwebEvents ?? []);
  const [metadataEvents, setMetadataEvents] = useState<MetadataEvent[]>(preloadedMetadataEvents ?? []);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalTime, setTotalTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [skipping, setSkipping] = useState(false);
  const [recordedTheme, setRecordedTheme] = useState<"dark" | "light" | null>(null);
  // Always start true — prevents "No replay data" flash before events load
  const [segmentsLoading, setSegmentsLoading] = useState(true);
  const [loadedSegments, setLoadedSegments] = useState(hasPreloadedEvents ? 1 : 0);
  const [totalSegments, setTotalSegments] = useState(hasPreloadedEvents ? 1 : 0);
  const [downloadProgress, setDownloadProgress] = useState<{ loaded: number; total: number | null } | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState(0);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("activity");
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [playerScale, setPlayerScale] = useState<{ scale: number; offsetX: number; offsetY: number; width: number; height: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const replayerRef = useRef<ReplayerInstance | null>(null);
  const segmentsLoadedRef = useRef(hasPreloadedEvents);
  const liveFeedRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rawTimeRef = useRef(0);
  const restoreRef = useRef<{ time: number; wasPlaying: boolean } | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

  // Skip-inactive refs (avoid re-renders in hot path)
  const userSpeedRef = useRef(1); // the speed the user chose
  const skippingRef = useRef(false);
  const lastEventCastTimeRef = useRef(0); // timestamp of last event-cast

  // Check credits (using project owner's credits for shared projects)
  useEffect(() => {
    if (!sessionDetail) return;
    const projectId = sessionDetail.session.project_id;
    api.getCredits(projectId).then((c) => {
      setCreditInfo(c);
      if (c.remaining <= 0) setCreditBlocked(true);
    }).catch(() => {});
  }, [sessionDetail]);

  // Load session detail (only if not pre-loaded from server)
  useEffect(() => {
    if (hasPreloadedDetail) return;
    api
      .getSession(sessionId)
      .then(setSessionDetail)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load session"))
      .finally(() => setLoading(false));
  }, [sessionId, hasPreloadedDetail]);

  // Load all segments — checks memory/sessionStorage cache, then API.
  // Also picks up inflight prefetch requests to avoid duplicate fetches.
  const loadSegments = useCallback(async () => {
    if (!sessionDetail || segmentsLoadedRef.current) return;
    segmentsLoadedRef.current = true;
    setSegmentsLoading(true);

    try {
      setTotalSegments(1);

      // 1. Check cache (memory → sessionStorage)
      let allEvents = getCachedSegments(sessionId);

      if (!allEvents || allEvents.length === 0) {
        // 2. Check if prefetch is already in flight
        const inflight = inflightFetches.get(sessionId);
        if (inflight) {
          allEvents = await inflight;
        } else {
          // 3. Fresh fetch from API with streaming progress
          allEvents = await api.getAllSegmentData(sessionId, (loaded, total) => {
            setDownloadProgress({ loaded, total });
          });
          setCachedSegments(sessionId, allEvents);
        }
      }

      if (!allEvents || allEvents.length === 0) {
        setSegmentsLoading(false);
        return;
      }

      const { rrweb, metadata } = splitEvents(allEvents);

      rrweb.sort((a, b) => (a as { timestamp: number }).timestamp - (b as { timestamp: number }).timestamp);
      metadata.sort((a, b) => a.timestamp - b.timestamp);

      setRrwebEvents(rrweb);
      setMetadataEvents(metadata);
      setLoadedSegments(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load events");
    } finally {
      setSegmentsLoading(false);
    }
  }, [sessionDetail, sessionId]);

  useEffect(() => {
    loadSegments();
  }, [loadSegments]);

  // Initialize @rrweb/replay Replayer
  useEffect(() => {
    if (rrwebEvents.length === 0 || !containerRef.current) return;

    // Clean up previous replayer
    if (replayerRef.current) {
      try { replayerRef.current.destroy(); } catch { /* ignore */ }
      replayerRef.current = null;
    }

    // Load replay CSS (once)
    if (!document.querySelector("link[data-rrweb-replay]")) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.setAttribute("data-rrweb-replay", "true");
      // Use the installed package version
      link.href = "https://cdn.jsdelivr.net/npm/@rrweb/replay@2.0.0-alpha.20/dist/style.css";
      document.head.appendChild(link);
    }

    import("@rrweb/replay").then(({ Replayer }) => {
      if (!containerRef.current) return;

      // Clear previous content and pass container directly as root.
      // rrweb creates its own .replayer-wrapper inside — we don't create one
      // to avoid double-nesting (both get position:absolute from our CSS).
      containerRef.current.innerHTML = "";

      const replayer = new Replayer(rrwebEvents as never[], {
        root: containerRef.current,
        skipInactive: false, // We handle skipping manually at 16x speed
        showWarning: false,
        showDebug: false,
        speed: userSpeedRef.current,
        mouseTail: { strokeStyle: "#00e5ff", lineWidth: 2 },
      }) as unknown as ReplayerInstance;

      replayerRef.current = replayer;

      const meta = replayer.getMetaData();
      setTotalTime(meta.totalTime);

      // Scale the replayer wrapper to fit within the container.
      // This keeps the mouse cursor in sync with the DOM via transform.
      const scaleToFit = () => {
        if (!containerRef.current || !replayer.wrapper) return false;
        const container = containerRef.current;
        const wrapper = replayer.wrapper;
        const iframe = wrapper.querySelector("iframe");
        if (!iframe) return false;

        const iframeW = parseFloat(iframe.getAttribute("width") || "0") || iframe.offsetWidth;
        const iframeH = parseFloat(iframe.getAttribute("height") || "0") || iframe.offsetHeight;
        if (iframeW === 0 || iframeH === 0) return false;

        const containerW = container.clientWidth;
        const containerH = container.clientHeight;
        if (containerW === 0 || containerH === 0) return false;

        const scale = Math.min(containerW / iframeW, containerH / iframeH, 1);

        wrapper.style.transformOrigin = "top left";
        wrapper.style.transform = `scale(${scale})`;
        wrapper.style.width = `${iframeW}px`;
        wrapper.style.height = `${iframeH}px`;

        // Center the scaled wrapper within the container
        const scaledW = iframeW * scale;
        const scaledH = iframeH * scale;
        const offsetX = Math.max(0, (containerW - scaledW) / 2);
        const offsetY = Math.max(0, (containerH - scaledH) / 2);
        wrapper.style.marginLeft = `${offsetX}px`;
        wrapper.style.marginTop = `${offsetY}px`;

        // Update scale state for heatmap positioning
        setPlayerScale({ scale, offsetX, offsetY, width: iframeW, height: iframeH });
        return true;
      };

      // Scale on resize events from rrweb (when it detects viewport meta)
      replayer.on("resize", () => {
        requestAnimationFrame(scaleToFit);
      });

      // Use ResizeObserver on container for reliable responsive scaling
      const ro = new ResizeObserver(() => requestAnimationFrame(scaleToFit));
      ro.observe(containerRef.current);
      resizeObserverRef.current = ro;

      // Retry scaleToFit until it succeeds — iframe may not have dimensions immediately
      let retries = 0;
      const retryScale = () => {
        if (scaleToFit()) return; // success
        retries++;
        if (retries < 20) setTimeout(retryScale, 100); // retry up to 2s
      };
      requestAnimationFrame(retryScale);

      // Detect recorded page theme from iframe body background
      const detectTheme = () => {
        const iframe = replayer.wrapper?.querySelector("iframe");
        if (!iframe) return false;
        try {
          const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
          if (!iframeDoc?.body) return false;
          const bg = getComputedStyle(iframeDoc.body).backgroundColor;
          if (!bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)") {
            // No explicit background — check html element
            const htmlBg = getComputedStyle(iframeDoc.documentElement).backgroundColor;
            if (htmlBg && htmlBg !== "transparent" && htmlBg !== "rgba(0, 0, 0, 0)") {
              setRecordedTheme(isLightColor(htmlBg) ? "light" : "dark");
              return true;
            }
            // Default to light if no background set (browsers default to white)
            setRecordedTheme("light");
            return true;
          }
          setRecordedTheme(isLightColor(bg) ? "light" : "dark");
          return true;
        } catch {
          return false;
        }
      };

      // Retry theme detection — iframe content may not be ready immediately
      let themeRetries = 0;
      const retryTheme = () => {
        if (detectTheme()) return;
        themeRetries++;
        if (themeRetries < 20) setTimeout(retryTheme, 150);
      };
      requestAnimationFrame(retryTheme);

      // Sync playing state from rrweb internal state changes
      replayer.on("state-change", (states: unknown) => {
        const s = states as { player?: string };
        if (s.player === "playing") {
          setPlaying(true);
        } else if (s.player === "paused") {
          setPlaying(false);
          rawTimeRef.current = replayer.getCurrentTime();
          setCurrentTime(rawTimeRef.current);
        }
      });

      // High-frequency time sync via event-cast (updates ref, not state)
      // Also tracks last event time for skip-inactive detection
      replayer.on("event-cast", () => {
        const t = replayer.getCurrentTime();
        rawTimeRef.current = t;
        lastEventCastTimeRef.current = t;
      });

      replayer.on("finish", () => {
        setPlaying(false);
        rawTimeRef.current = meta.totalTime;
        setCurrentTime(meta.totalTime);
        // Reset skip state
        if (skippingRef.current) {
          skippingRef.current = false;
          setSkipping(false);
        }
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
      });

      // Restore position after multi-segment reload
      if (restoreRef.current) {
        const { time, wasPlaying } = restoreRef.current;
        restoreRef.current = null;
        if (wasPlaying) {
          replayer.play(time);
        } else {
          replayer.pause(time);
          rawTimeRef.current = time;
          setCurrentTime(time);
        }
      }
    }).catch((err) => {
      console.error("Failed to load @rrweb/replay:", err);
      setError("Failed to initialize replay player: " + (err instanceof Error ? err.message : String(err)));
    });

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (resizeObserverRef.current) {
        resizeObserverRef.current.disconnect();
        resizeObserverRef.current = null;
      }
      if (replayerRef.current) {
        try { replayerRef.current.destroy(); } catch { /* ignore */ }
        replayerRef.current = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rrwebEvents]);

  // Poll replayer time → state at 60ms while playing.
  // Also handles skip-inactive: reads replayer.getCurrentTime() directly
  // (rawTimeRef is stale during idle because event-cast doesn't fire).
  useEffect(() => {
    if (playing) {
      timerRef.current = setInterval(() => {
        if (!replayerRef.current) return;

        // Read the LIVE replayer time — this advances even during idle periods
        const liveTime = replayerRef.current.getCurrentTime();
        rawTimeRef.current = liveTime;
        setCurrentTime(liveTime);

        // Skip-inactive: gap between live replayer time and last event-cast
        const gap = liveTime - lastEventCastTimeRef.current;

        if (gap > INACTIVE_THRESHOLD && !skippingRef.current) {
          // Enter skip mode — boost to 16x
          skippingRef.current = true;
          setSkipping(true);
          try { replayerRef.current.setConfig({ speed: SKIP_SPEED }); } catch { /* ignore */ }
        } else if (gap < 300 && skippingRef.current) {
          // Events are flowing again — restore user speed
          skippingRef.current = false;
          setSkipping(false);
          try { replayerRef.current.setConfig({ speed: userSpeedRef.current }); } catch { /* ignore */ }
        }
      }, 60);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      // Reset skip state when paused
      if (skippingRef.current) {
        skippingRef.current = false;
        setSkipping(false);
        if (replayerRef.current) {
          try { replayerRef.current.setConfig({ speed: userSpeedRef.current }); } catch { /* ignore */ }
        }
      }
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [playing]);

  // Auto-scroll live feed
  useEffect(() => {
    if (!liveFeedRef.current) return;
    const items = liveFeedRef.current.querySelectorAll("[data-live-active='true']");
    const lastActive = items[items.length - 1];
    if (lastActive) {
      lastActive.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [currentTime]);

  // ── Player controls ──

  const handlePlay = () => {
    if (!replayerRef.current) return;
    if (currentTime >= totalTime) {
      replayerRef.current.play(0);
      setCurrentTime(0);
      rawTimeRef.current = 0;
    } else {
      replayerRef.current.play(currentTime);
    }
    setPlaying(true);
  };

  const handlePause = () => {
    if (!replayerRef.current) return;
    replayerRef.current.pause();
    const t = replayerRef.current.getCurrentTime();
    rawTimeRef.current = t;
    setCurrentTime(t);
    setPlaying(false);
  };

  const handleToggle = () => {
    if (playing) handlePause();
    else handlePlay();
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!replayerRef.current || totalTime <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const seekTime = pct * totalTime;
    replayerRef.current.pause(seekTime);
    rawTimeRef.current = seekTime;
    setCurrentTime(seekTime);
    setPlaying(false);
  };

  const handleTimelineHover = (e: React.MouseEvent<HTMLDivElement>) => {
    if (totalTime <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverTime(pct * totalTime);
    setHoverX(e.clientX - rect.left);
  };

  const handleSpeed = () => {
    const speeds = [0.5, 1, 2, 4, 16];
    const nextIdx = (speeds.indexOf(speed) + 1) % speeds.length;
    const newSpeed = speeds[nextIdx];
    setSpeed(newSpeed);
    userSpeedRef.current = newSpeed;
    if (replayerRef.current && !skippingRef.current) {
      try { replayerRef.current.setConfig({ speed: newSpeed }); } catch { /* ignore */ }
    }
  };

  const gotoEvent = (evt: MetadataEvent) => {
    if (rrwebEvents.length === 0 || !replayerRef.current) return;
    const baseTs = (rrwebEvents[0] as { timestamp: number }).timestamp;
    const offset = evt.timestamp - baseTs;
    replayerRef.current.pause(offset);
    rawTimeRef.current = offset;
    setCurrentTime(offset);
    setPlaying(false);
  };

  const seekBy = useCallback((deltaMs: number) => {
    if (!replayerRef.current || totalTime <= 0) return;
    const t = Math.max(0, Math.min(totalTime, rawTimeRef.current + deltaMs));
    replayerRef.current.pause(t);
    rawTimeRef.current = t;
    setCurrentTime(t);
    setPlaying(false);
  }, [totalTime]);

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input/textarea
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      switch (e.key) {
        case " ": // Space → play/pause
          e.preventDefault();
          if (playing) handlePause();
          else handlePlay();
          break;
        case "ArrowLeft": // ← → skip back 5s (shift: 10s)
          e.preventDefault();
          seekBy(e.shiftKey ? -10000 : -5000);
          break;
        case "ArrowRight": // → skip forward 5s (shift: 10s)
          e.preventDefault();
          seekBy(e.shiftKey ? 10000 : 5000);
          break;
        case "ArrowUp": // ↑ → speed up
          e.preventDefault();
          handleSpeed();
          break;
        case "ArrowDown": { // ↓ → speed down
          e.preventDefault();
          const speeds = [0.5, 1, 2, 4, 16];
          const prevIdx = (speeds.indexOf(speed) - 1 + speeds.length) % speeds.length;
          const newSpeed = speeds[prevIdx];
          setSpeed(newSpeed);
          userSpeedRef.current = newSpeed;
          if (replayerRef.current && !skippingRef.current) {
            try { replayerRef.current.setConfig({ speed: newSpeed }); } catch { /* ignore */ }
          }
          break;
        }
        case "0":
        case "Home": // Go to start
          e.preventDefault();
          seekBy(-Infinity);
          break;
        case "End": // Go to end
          e.preventDefault();
          seekBy(Infinity);
          break;
        case "f":
        case "F": // Fullscreen toggle
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            if (document.fullscreenElement) {
              document.exitFullscreen().catch(() => {});
            } else {
              containerRef.current?.closest("[data-player-root]")?.requestFullscreen().catch(() => {});
            }
          }
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, totalTime, seekBy]);

  // ── Render states ──

  // Helper to format bytes
  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-glow border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-dim text-sm">Loading session...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card border-danger/20 max-w-lg mx-auto mt-12">
        <div className="text-center py-8">
          <p className="text-danger mb-4">{error}</p>
          <a href={sessionDetail ? `/projects/${sessionDetail.session.project_id}` : "/projects"} className="btn-secondary">Back to Sessions</a>
        </div>
      </div>
    );
  }

  if (creditBlocked) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="max-w-[340px] w-full mx-4 text-center">
          <p className="text-[11px] tracking-[.15em] uppercase mb-3" style={{ color: "var(--t-text-faint)" }}>
            {creditInfo?.used ?? 0}/{creditInfo?.credits ?? 0} sessions used
          </p>
          <p className="text-[15px] mb-6" style={{ color: "var(--t-text)" }}>
            Free tier limit reached.
          </p>
          <div className="flex gap-2 justify-center">
            <a href="/upgrade" className="px-5 py-2 rounded-lg text-[12px] font-medium no-underline" style={{ background: "var(--t-glow)", color: "#fff" }}>
              Buy More Sessions
            </a>
            <a href={sessionDetail ? `/projects/${sessionDetail.session.project_id}` : "/projects"} className="px-5 py-2 rounded-lg text-[12px] font-medium no-underline" style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-separator)" }}>
              Sessions
            </a>
          </div>
        </div>
      </div>
    );
  }

  const baseTs = rrwebEvents.length > 0 ? (rrwebEvents[0] as { timestamp: number }).timestamp : 0;
  const progress = totalTime > 0 ? (currentTime / totalTime) * 100 : 0;

  // Live feed: errors + network + console logs
  const liveFeedEvents = metadataEvents
    .filter((e) => e.type === "js_error" || e.type === "network_request" || e.type === "console_log")
    .sort((a, b) => a.timestamp - b.timestamp);

  const errorCount = metadataEvents.filter((e) => e.type === "js_error").length;
  const networkCount = metadataEvents.filter((e) => e.type === "network_request").length;
  const failedCount = metadataEvents.filter((e) => e.type === "network_request" && (e.status as number) >= 400).length;
  const consoleCount = metadataEvents.filter((e) => e.type === "console_log").length;

  // Timeline markers
  const errorMarkers = metadataEvents
    .filter((e) => e.type === "js_error")
    .map((e) => ({ pct: ((e.timestamp - baseTs) / totalTime) * 100, evt: e }))
    .filter((m) => m.pct >= 0 && m.pct <= 100);

  const failedNetMarkers = metadataEvents
    .filter((e) => e.type === "network_request" && (e.status as number) >= 400)
    .map((e) => ({ pct: ((e.timestamp - baseTs) / totalTime) * 100, evt: e }))
    .filter((m) => m.pct >= 0 && m.pct <= 100);

  // Time ticks for timeline
  const timeTicks = getTimeTicks(totalTime);

  // Session metadata
  const sessionMeta = metadataEvents.find((e) => e.type === "session_meta") as SessionMetaEvent | undefined;
  const ua = sessionMeta?.userAgent ? parseUserAgent(String(sessionMeta.userAgent)) : null;

  // Click events for heatmap
  const clickEvents = metadataEvents.filter((e): e is ClickEvent => e.type === "mouse_click_detail");
  const clickCount = clickEvents.length;

  // Network events
  const networkEvents = metadataEvents.filter((e) => e.type === "network_request");

  // Console events
  const consoleEvents = metadataEvents.filter((e) => e.type === "console_log");

  // Device info - pull from sessionMeta or from session detail metadata
  const sessionGeo = sessionDetail?.session as { country?: string; city?: string; country_code?: string } | undefined;
  const deviceInfo = sessionMeta ? {
    screenSize: sessionMeta.screenWidth && sessionMeta.screenHeight
      ? `${sessionMeta.screenWidth} × ${sessionMeta.screenHeight}`
      : null,
    pixelRatio: sessionMeta.devicePixelRatio,
    language: sessionMeta.language,
    timezone: sessionMeta.timezone,
    colorScheme: sessionMeta.colorScheme,
    connection: sessionMeta.connectionType,
    touchSupport: sessionMeta.touchSupport,
    country: sessionMeta.country || sessionGeo?.country,
    city: sessionMeta.city || sessionGeo?.city,
    countryCode: sessionMeta.country_code || sessionGeo?.country_code,
  } : null;

  // Detect mobile sessions — use MobileReplayPlayer for native app recordings
  const sessionPlatform = (sessionDetail?.session?.metadata as Record<string, unknown>)?.platform as string | undefined;
  const hasMobileEvents = metadataEvents.some((e) => e.type === "app_launch" || e.type === "screen_snapshot" || e.type === "screen_diff" || e.type === "app_state_change");
  const isMobileSession = sessionPlatform === "react-native" || sessionPlatform === "flutter" || sessionPlatform === "swift" || sessionPlatform === "kotlin" || (hasMobileEvents && rrwebEvents.length === 0);

  if (isMobileSession && !segmentsLoading) {
    const allMobileEvents = [...rrwebEvents, ...metadataEvents];
    const mobileMetadata = (sessionDetail?.session?.metadata as Record<string, unknown>) || {};
    const mobileDevice = mobileMetadata.device as Record<string, unknown> | undefined;
    const mobileErrorCount = metadataEvents.filter((e) => e.type === "js_error").length;
    const mobileNetCount = metadataEvents.filter((e) => e.type === "network_request").length;
    const mobileScreens = metadataEvents.filter((e) => e.type === "screen_view").length;

    return (
      <div className="animate-fade-in" data-player-root>
        {/* Header — same as web */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <a href={sessionDetail ? `/projects/${sessionDetail.session.project_id}` : "/projects"} className="text-dim hover:text-lite text-sm mb-1 inline-flex items-center gap-1 transition-colors">
              <svg className="w-4 h-4" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 12L6 8l4-4" /></svg>
              Back to Sessions
            </a>
            <h2 className="text-xl font-bold">
              Session <span className="text-glow font-mono">{sessionId.slice(0, 8)}</span>
            </h2>
            <p className="text-dim text-sm mt-0.5">
              {sessionDetail && (
                <>
                  {sessionDetail.session.total_events} events
                  {mobileDevice && <> &middot; {String(mobileDevice.deviceModel || "")} {String(mobileDevice.platform || "")} {String(mobileDevice.osVersion || "")}</>}
                  {sessionDetail.session.user_identifier && (
                    <> &middot; <span className="text-glow">{sessionDetail.session.user_identifier}</span></>
                  )}
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {mobileErrorCount > 0 && (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-danger/10 border border-danger/20 text-xs font-semibold text-danger">
                <span className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse" />
                {mobileErrorCount} error{mobileErrorCount !== 1 ? "s" : ""}
              </span>
            )}
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-3 border border-surface-4 text-xs font-semibold text-dim">
              {mobileNetCount} request{mobileNetCount !== 1 ? "s" : ""}
            </span>
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-3 border border-surface-4 text-xs font-semibold text-dim">
              {mobileScreens} screen{mobileScreens !== 1 ? "s" : ""}
            </span>
          </div>
        </div>
        <MobileReplayPlayer
          sessionId={sessionId}
          events={allMobileEvents}
          metadata={mobileMetadata}
        />
      </div>
    );
  }

  return (
    <div className="animate-fade-in" data-player-root>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <a href={sessionDetail ? `/projects/${sessionDetail.session.project_id}` : "/projects"} className="text-dim hover:text-lite text-sm mb-1 inline-flex items-center gap-1 transition-colors">
            <svg className="w-4 h-4" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10 12L6 8l4-4" />
            </svg>
            Back to Sessions
          </a>
          <h2 className="text-xl font-bold">
            Session <span className="text-glow font-mono">{sessionId.slice(0, 8)}</span>
          </h2>
          <p className="text-dim text-sm mt-0.5">
            {sessionDetail && (
              <>
                {sessionDetail.session.total_events} events
                {totalTime > 0 && <> &middot; {formatTime(totalTime)} duration</>}
                {ua && <> &middot; {ua.browser} on {ua.os}</>}
                {sessionDetail.session.user_identifier && (
                  <> &middot; <span className="text-glow">{sessionDetail.session.user_identifier}</span></>
                )}
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {errorCount > 0 && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-danger/10 border border-danger/20 text-xs font-semibold text-danger">
              <span className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse" />
              {errorCount} error{errorCount !== 1 ? "s" : ""}
            </span>
          )}
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-3 border border-surface-4 text-xs font-semibold text-dim">
            {networkCount} request{networkCount !== 1 ? "s" : ""}
            {failedCount > 0 && <span className="text-danger"> ({failedCount} failed)</span>}
          </span>
        </div>
      </div>

      {/* Session Info Bar */}
      {deviceInfo && (
        <div className="mb-4 p-3 bg-surface-1 border border-surface-3 rounded-xl flex flex-wrap items-center gap-4 text-xs">
          {/* Location */}
          {(deviceInfo.city || deviceInfo.country) && (
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-glow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" />
                <circle cx="12" cy="9" r="2.5" />
              </svg>
              <span className="text-lite">
                {deviceInfo.city && <span>{deviceInfo.city}, </span>}
                {deviceInfo.country}
                {deviceInfo.countryCode && (
                  <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-surface-3 text-dim font-mono">
                    {deviceInfo.countryCode}
                  </span>
                )}
              </span>
            </div>
          )}

          {/* Device/Screen */}
          {deviceInfo.screenSize && (
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="3" width="20" height="14" rx="2" />
                <path d="M8 21h8M12 17v4" />
              </svg>
              <span className="text-dim">
                {deviceInfo.screenSize}
                {deviceInfo.pixelRatio && <span className="text-dim/60"> @{deviceInfo.pixelRatio}x</span>}
              </span>
            </div>
          )}

          {/* Browser/OS */}
          {ua && (
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20M12 2c2.5 2.5 4 6 4 10s-1.5 7.5-4 10c-2.5-2.5-4-6-4-10s1.5-7.5 4-10" />
              </svg>
              <span className="text-dim">{ua.browser} on {ua.os}</span>
            </div>
          )}

          {/* Connection */}
          {deviceInfo.connection && (
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M5 12.55a11 11 0 0114 0M8.53 16.11a6 6 0 016.95 0M12 20h.01" />
              </svg>
              <span className="text-dim uppercase">{deviceInfo.connection}</span>
            </div>
          )}

          {/* Theme */}
          {deviceInfo.colorScheme && (
            <div className="flex items-center gap-2">
              {deviceInfo.colorScheme === "dark" ? (
                <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
                </svg>
              ) : (
                <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="5" />
                  <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                </svg>
              )}
              <span className="text-dim capitalize">{deviceInfo.colorScheme} mode</span>
            </div>
          )}

          {/* Touch */}
          {deviceInfo.touchSupport && (
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 11v5M12 8v.01M7 11l5-7 5 7M12 16v.01" />
              </svg>
              <span className="text-dim">Touch</span>
            </div>
          )}

          {/* Timezone */}
          {deviceInfo.timezone && (
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 6v6l4 2" />
              </svg>
              <span className="text-dim text-[10px]">{deviceInfo.timezone}</span>
            </div>
          )}
        </div>
      )}

      {/* Main layout: Player (left) + Live Feed (right) */}
      <div className="flex gap-4" style={{ height: "calc(100vh - 180px)", minHeight: 520 }}>
        {/* Player + Controls */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div
            ref={containerRef}
            className={`rounded-xl overflow-hidden border border-surface-3 flex-1 relative transition-colors duration-300 ${
              recordedTheme === "light" ? "bg-white" : "bg-black"
            }`}
            style={{ minHeight: 0 }}
          >
            {rrwebEvents.length === 0 && (
              <div className="flex items-center justify-center h-full text-dim">
                {segmentsLoading || loading ? (
                  <div className="text-center w-64">
                    {/* Animated spinner */}
                    <div className="w-10 h-10 border-2 border-glow/30 border-t-glow rounded-full animate-spin mx-auto mb-4" />

                    <p className="text-sm font-medium mb-2">
                      {downloadProgress ? "Downloading session..." : "Preparing replay..."}
                    </p>

                    {/* Progress bar */}
                    {downloadProgress && (
                      <div className="mb-2">
                        <div className="w-full h-1.5 rounded-full bg-surface-3 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300 ease-out"
                            style={{
                              width: downloadProgress.total
                                ? `${Math.min(100, (downloadProgress.loaded / downloadProgress.total) * 100)}%`
                                : "60%",
                              background: "linear-gradient(90deg, var(--color-glow), #c4b5fd)",
                            }}
                          />
                        </div>
                        <p className="text-xs mt-1.5 text-dim/60">
                          {formatBytes(downloadProgress.loaded)}
                          {downloadProgress.total ? ` / ${formatBytes(downloadProgress.total)}` : " downloaded"}
                        </p>
                      </div>
                    )}

                    {!downloadProgress && (
                      <p className="text-xs text-dim/60">This may take a moment for longer sessions</p>
                    )}
                  </div>
                ) : (
                  <p>No replay data available for this session.</p>
                )}
              </div>
            )}

            {/* Click Heatmap Overlay */}
            {showHeatmap && clickEvents.length > 0 && playerScale && (
              <>
                {/* Semi-transparent background over full container */}
                <div className="absolute inset-0 z-20 pointer-events-none bg-black/20" />
                {/* Heatmap positioned to match scaled player */}
                <div
                  className="absolute z-20 pointer-events-none"
                  style={{
                    left: playerScale.offsetX,
                    top: playerScale.offsetY,
                    width: playerScale.width * playerScale.scale,
                    height: playerScale.height * playerScale.scale,
                  }}
                >
                  {clickEvents.map((click, i) => {
                    // Calculate position relative to the recorded viewport, then scale
                    const x = click.x * playerScale.scale;
                    const y = click.y * playerScale.scale;
                    // Normalize intensity based on click density
                    const clicksNearby = clickEvents.filter((c) =>
                      Math.abs(c.x - click.x) < 30 && Math.abs(c.y - click.y) < 30
                    ).length;
                    const intensity = Math.min(clicksNearby / 3, 1);
                    const size = (30 + intensity * 20) * playerScale.scale;

                    return (
                      <div
                        key={`click-${i}`}
                        className="absolute rounded-full"
                        style={{
                          left: x,
                          top: y,
                          width: size,
                          height: size,
                          transform: "translate(-50%, -50%)",
                          background: `radial-gradient(circle, rgba(239, 68, 68, ${0.4 + intensity * 0.4}) 0%, rgba(239, 68, 68, 0) 70%)`,
                          boxShadow: `0 0 ${(10 + intensity * 15) * playerScale.scale}px rgba(239, 68, 68, ${0.3 + intensity * 0.3})`,
                        }}
                        title={click.target ? `Click: ${click.target.slice(0, 50)}` : `Click at ${click.x}, ${click.y}`}
                      />
                    );
                  })}
                </div>
                {/* Heatmap legend */}
                <div className="absolute bottom-4 left-4 z-30 bg-black/70 backdrop-blur-sm rounded-lg px-3 py-2 text-xs text-white">
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-3 h-3 rounded-full bg-red-500/40" />
                    <span>Low</span>
                    <div className="w-3 h-3 rounded-full bg-red-500/80" />
                    <span>High</span>
                  </div>
                  <div className="text-white/60">{clickCount} total clicks</div>
                </div>
              </>
            )}

            {/* Skip indicator overlay — centered with animation */}
            {skipping && (
              <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center">
                <div
                  className="flex items-center gap-3 px-5 py-3 rounded-2xl"
                  style={{
                    backgroundColor: "rgba(0,0,0,0.75)",
                    backdropFilter: "blur(8px)",
                    border: "1px solid rgba(0,229,255,0.3)",
                    boxShadow: "0 0 30px rgba(0,229,255,0.15)",
                    animation: "pulse 1.5s ease-in-out infinite",
                  }}
                >
                  {/* Fast-forward icon */}
                  <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" style={{ color: "#00e5ff" }}>
                    <path d="M3 4v16l8-8zm10 0v16l8-8z" fill="currentColor" />
                  </svg>
                  <div>
                    <div className="text-sm font-bold font-mono" style={{ color: "#00e5ff" }}>16x</div>
                    <div className="text-[10px]" style={{ color: "rgba(255,255,255,0.5)" }}>skipping inactivity</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Custom playback controls */}
          <div className="mt-3 bg-surface-1 border border-surface-3 rounded-xl px-4 py-3">
            {/* Enhanced Timeline with markers + time ticks */}
            <div
              ref={timelineRef}
              className="relative cursor-pointer group mb-1"
              onClick={handleSeek}
              onMouseMove={handleTimelineHover}
              onMouseLeave={() => setHoverTime(null)}
              role="slider"
              aria-label="Seek timeline"
              aria-valuemin={0}
              aria-valuemax={totalTime}
              aria-valuenow={currentTime}
              tabIndex={0}
            >
              {/* Scrub bar */}
              <div className="relative h-8">
                {/* Track background */}
                <div
                  className="absolute top-1/2 -translate-y-1/2 left-0 right-0 rounded-full overflow-hidden transition-all"
                  style={{ height: 6, backgroundColor: "var(--color-surface-3, #1e1e2e)" }}
                >
                  {/* Progress fill */}
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${progress}%`,
                      backgroundColor: "var(--color-glow, #00e5ff)",
                      boxShadow: "0 0 6px var(--color-glow, #00e5ff)",
                      transition: "width 75ms linear",
                    }}
                  />
                </div>

                {/* Hover: thicker track */}
                <div
                  className="absolute top-1/2 -translate-y-1/2 left-0 right-0 rounded-full overflow-hidden opacity-0 group-hover:opacity-100 transition-opacity"
                  style={{ height: 10, backgroundColor: "var(--color-surface-3, #1e1e2e)" }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${progress}%`,
                      backgroundColor: "var(--color-glow, #00e5ff)",
                      boxShadow: "0 0 8px var(--color-glow, #00e5ff)",
                      transition: "width 75ms linear",
                    }}
                  />
                </div>

                {/* Error markers */}
                {errorMarkers.map((m, i) => (
                  <div
                    key={`em-${i}`}
                    className="absolute top-1/2 w-2.5 h-2.5 rounded-full border z-10 hover:scale-150 transition-transform"
                    style={{
                      left: `${m.pct}%`,
                      transform: "translateX(-50%) translateY(-50%)",
                      backgroundColor: "#e53e3e",
                      borderColor: "var(--color-surface-0, #0a0a0f)",
                    }}
                    title={`Error: ${String(m.evt.message || "JS Error")} at ${formatTime(m.evt.timestamp - baseTs)}`}
                    onClick={(e) => { e.stopPropagation(); gotoEvent(m.evt); }}
                  />
                ))}

                {/* Failed network markers */}
                {failedNetMarkers.map((m, i) => (
                  <div
                    key={`nm-${i}`}
                    className="absolute top-1/2 w-2 h-2 rounded-sm border z-10 hover:scale-150 transition-transform"
                    style={{
                      left: `${m.pct}%`,
                      transform: "translateX(-50%) translateY(-50%)",
                      backgroundColor: "#ecc94b",
                      borderColor: "var(--color-surface-0, #0a0a0f)",
                    }}
                    title={`${String(m.evt.method)} ${String(m.evt.url).split("?")[0]} → ${m.evt.status}`}
                    onClick={(e) => { e.stopPropagation(); gotoEvent(m.evt); }}
                  />
                ))}

                {/* Playhead thumb */}
                <div
                  className="absolute top-1/2 rounded-full shadow-lg z-20 group-hover:scale-125 transition-transform"
                  style={{
                    left: `${progress}%`,
                    transform: "translateX(-50%) translateY(-50%)",
                    width: 14,
                    height: 14,
                    backgroundColor: "var(--color-glow, #00e5ff)",
                    border: "2px solid var(--color-surface-0, #0a0a0f)",
                    boxShadow: "0 0 8px var(--color-glow, #00e5ff)",
                  }}
                />

                {/* Hover tooltip */}
                {hoverTime !== null && (
                  <div
                    className="absolute z-30 px-1.5 py-0.5 rounded font-mono pointer-events-none"
                    style={{
                      top: -28,
                      left: `${hoverX}px`,
                      transform: "translateX(-50%)",
                      fontSize: 10,
                      backgroundColor: "var(--color-surface-3, #1e1e2e)",
                      color: "var(--color-lite, #e0e0e0)",
                    }}
                  >
                    {formatTime(hoverTime)}
                  </div>
                )}
              </div>

              {/* Time tick labels */}
              {timeTicks.length > 0 && (
                <div className="relative h-4 -mt-1">
                  {/* Start label */}
                  <span className="absolute left-0 text-[9px] font-mono text-dim/50">0:00</span>
                  {/* Tick marks */}
                  {timeTicks.map((t) => {
                    const pct = (t / totalTime) * 100;
                    return (
                      <span
                        key={t}
                        className="absolute text-[9px] font-mono text-dim/50"
                        style={{ left: `${pct}%`, transform: "translateX(-50%)" }}
                      >
                        {formatTime(t)}
                      </span>
                    );
                  })}
                  {/* End label */}
                  <span className="absolute right-0 text-[9px] font-mono text-dim/50">{formatTime(totalTime)}</span>
                </div>
              )}
            </div>

            {/* Controls row */}
            <div className="flex items-center justify-between mt-1">
              <div className="flex items-center gap-3">
                {/* Skip back 5s */}
                <button
                  onClick={() => seekBy(-5000)}
                  className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-surface-3 text-dim hover:text-lite transition-colors"
                  aria-label="Skip back 5 seconds"
                  title="Skip back 5s (←)"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12.5 3C7.26 3 3 7.26 3 12.5S7.26 22 12.5 22c4.5 0 8.27-3.14 9.24-7.35l-1.93-.51c-.72 3.14-3.53 5.48-6.81 5.48C8.96 19.62 6 16.66 6 12.5S8.96 5.38 12.5 5.38c1.77 0 3.37.72 4.53 1.88L13 11.3h8V3.3l-2.89 2.89A9.46 9.46 0 0012.5 3z"/>
                    <text x="10" y="15.5" fontSize="7" fontWeight="bold" fill="currentColor" textAnchor="middle">5</text>
                  </svg>
                </button>

                {/* Play/Pause */}
                <button
                  onClick={handleToggle}
                  className="w-9 h-9 flex items-center justify-center rounded-full bg-glow/10 hover:bg-glow/20 text-glow transition-colors"
                  aria-label={playing ? "Pause" : "Play"}
                  title={playing ? "Pause (Space)" : "Play (Space)"}
                >
                  {playing ? (
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor">
                      <rect x="3" y="2" width="4" height="12" rx="1" />
                      <rect x="9" y="2" width="4" height="12" rx="1" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M4 2.5v11l9-5.5z" />
                    </svg>
                  )}
                </button>

                {/* Skip forward 5s */}
                <button
                  onClick={() => seekBy(5000)}
                  className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-surface-3 text-dim hover:text-lite transition-colors"
                  aria-label="Skip forward 5 seconds"
                  title="Skip forward 5s (→)"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M11.5 3c5.24 0 9.5 4.26 9.5 9.5S16.74 22 11.5 22c-4.5 0-8.27-3.14-9.24-7.35l1.93-.51c.72 3.14 3.53 5.48 6.81 5.48 3.54 0 6.5-2.96 6.5-7.12S15.04 5.38 11.5 5.38c-1.77 0-3.37.72-4.53 1.88L11 11.3H3V3.3l2.89 2.89A9.46 9.46 0 0111.5 3z"/>
                    <text x="14" y="15.5" fontSize="7" fontWeight="bold" fill="currentColor" textAnchor="middle">5</text>
                  </svg>
                </button>

                <span className="text-xs font-mono text-dim">
                  {formatTime(currentTime)} / {formatTime(totalTime)}
                </span>
                {skipping && (
                  <span className="text-[10px] font-bold text-glow animate-pulse">
                    skipping idle...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                {/* Click Heatmap Toggle */}
                {clickCount > 0 && (
                  <button
                    onClick={() => setShowHeatmap(!showHeatmap)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      showHeatmap
                        ? "bg-danger/20 text-danger border border-danger/30"
                        : "bg-surface-3 hover:bg-surface-4 text-dim"
                    }`}
                    title="Toggle click heatmap"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="12" r="3" />
                      <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.5" />
                      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.3" />
                    </svg>
                    {clickCount} clicks
                  </button>
                )}

                {/* Keyboard shortcuts hint */}
                <div className="hidden md:flex items-center gap-1.5 text-dim/40 text-[10px]">
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">Space</kbd>
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">←</kbd>
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">→</kbd>
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">F</kbd>
                </div>

                {/* Speed control */}
                <button
                  onClick={handleSpeed}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                    skipping
                      ? "bg-glow/20 text-glow"
                      : "bg-surface-3 hover:bg-surface-4 text-dim"
                  }`}
                  aria-label="Change playback speed (↑/↓)"
                  title="Change speed (↑/↓)"
                >
                  {skipping ? `${SKIP_SPEED}x` : `${speed}x`}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Live Feed Sidebar */}
        <div className="w-[340px] shrink-0 flex flex-col bg-surface-1 border border-surface-3 rounded-xl overflow-hidden">
          {/* Tab Navigation */}
          <div className="px-2 py-2 border-b border-surface-3 bg-surface-2/50">
            <div className="flex gap-1">
              <button
                onClick={() => setSidebarTab("activity")}
                className={`flex-1 px-2 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  sidebarTab === "activity"
                    ? "bg-glow/20 text-glow"
                    : "text-dim hover:text-lite hover:bg-surface-3"
                }`}
              >
                Activity
                {errorCount > 0 && (
                  <span className="ml-1 w-1.5 h-1.5 rounded-full bg-danger inline-block" />
                )}
              </button>
              <button
                onClick={() => setSidebarTab("network")}
                className={`flex-1 px-2 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  sidebarTab === "network"
                    ? "bg-glow/20 text-glow"
                    : "text-dim hover:text-lite hover:bg-surface-3"
                }`}
              >
                Network
                <span className="ml-1 text-[9px] opacity-60">({networkCount})</span>
              </button>
              <button
                onClick={() => setSidebarTab("console")}
                className={`flex-1 px-2 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  sidebarTab === "console"
                    ? "bg-glow/20 text-glow"
                    : "text-dim hover:text-lite hover:bg-surface-3"
                }`}
              >
                Console
                <span className="ml-1 text-[9px] opacity-60">({consoleCount})</span>
              </button>
              <button
                onClick={() => setSidebarTab("clicks")}
                className={`flex-1 px-2 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  sidebarTab === "clicks"
                    ? "bg-glow/20 text-glow"
                    : "text-dim hover:text-lite hover:bg-surface-3"
                }`}
              >
                Clicks
                <span className="ml-1 text-[9px] opacity-60">({clickCount})</span>
              </button>
            </div>
          </div>

          <div ref={liveFeedRef} className="flex-1 overflow-y-auto">
            {/* Activity Tab - Mixed feed */}
            {sidebarTab === "activity" && (
              liveFeedEvents.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>Events will appear here during playback</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {liveFeedEvents.map((evt, i) => {
                    const offset = evt.timestamp - baseTs;
                    const isVisible = offset <= currentTime + 500;
                    const isLatest = isVisible && (i === liveFeedEvents.length - 1 || (liveFeedEvents[i + 1].timestamp - baseTs) > currentTime + 500);
                    const isFuture = !isVisible;

                    // ── JS Error ──
                    if (evt.type === "js_error") {
                      return (
                        <div
                          key={`e-${i}`}
                          data-live-active={isLatest ? "true" : undefined}
                          onClick={() => gotoEvent(evt)}
                          className={`px-3 py-2.5 cursor-pointer transition-all duration-300 ${
                            isFuture ? "opacity-20 grayscale"
                            : isLatest ? "bg-danger/10 border-l-2 border-danger"
                            : "opacity-70 hover:opacity-100 hover:bg-surface-2/50"
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                            <span className="w-2 h-2 rounded-full bg-danger shrink-0" />
                            <span className="text-[10px] font-bold uppercase text-danger tracking-wider">Error</span>
                          </div>
                          <div className="ml-12">
                            <p className="text-xs text-danger font-medium leading-snug">{String(evt.message || "JS Error")}</p>
                            {(evt.source as string) && (
                              <p className="text-[10px] font-mono text-dim mt-0.5 truncate">
                                {String(evt.source)}{evt.lineno ? `:${String(evt.lineno)}` : ""}
                              </p>
                            )}
                            {(evt.stack as string) && (
                              <pre className="text-[10px] font-mono text-dim/60 mt-1 whitespace-pre-wrap line-clamp-2 leading-tight">
                                {String(evt.stack).split("\n").slice(0, 2).join("\n")}
                              </pre>
                            )}
                          </div>
                        </div>
                      );
                    }

                    // ── Console Log ──
                    if (evt.type === "console_log") {
                      const level = String(evt.level || "log");
                      const isWarn = level === "warn";
                      const isError = level === "error";
                      const color = isError ? "text-danger" : isWarn ? "text-warning" : "text-glow";
                      const bgColor = isError ? "bg-danger/10 border-danger" : isWarn ? "bg-warning/10 border-warning" : "bg-glow/5 border-glow";

                      return (
                        <div
                          key={`c-${i}`}
                          data-live-active={isLatest ? "true" : undefined}
                          onClick={() => gotoEvent(evt)}
                          className={`px-3 py-2.5 cursor-pointer transition-all duration-300 ${
                            isFuture ? "opacity-20 grayscale"
                            : isLatest ? `${bgColor} border-l-2`
                            : "opacity-70 hover:opacity-100 hover:bg-surface-2/50"
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                            <svg className={`w-3 h-3 shrink-0 ${color}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                              <rect x="2" y="3" width="12" height="10" rx="1.5" />
                              <path d="M5 8l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            <span className={`text-[10px] font-bold uppercase tracking-wider ${color}`}>
                              {level}
                            </span>
                          </div>
                          <div className="ml-12">
                            <p className="text-xs font-mono text-lite/80 leading-snug line-clamp-2">
                              {String(evt.message || "")}
                            </p>
                          </div>
                        </div>
                      );
                    }

                    // ── Network Request ──
                    const status = evt.status as number;
                    const duration = (evt.duration as number) || 0;
                    const method = String(evt.method || "GET");
                    const url = String(evt.url || "");
                    const isErr = status >= 400 || status === 0;
                    const isSlow = duration > 1000;

                    const urlPath = url.split("?")[0];
                    const pathParts = urlPath.replace(/https?:\/\/[^/]+/, "").split("/").filter(Boolean);
                    const shortPath = pathParts.length > 2
                      ? "/.../" + pathParts.slice(-2).join("/")
                      : "/" + pathParts.join("/");
                    const host = url.match(/https?:\/\/([^/]+)/)?.[1] || "";

                    return (
                      <div
                        key={`n-${i}`}
                        data-live-active={isLatest ? "true" : undefined}
                        onClick={() => gotoEvent(evt)}
                        className={`px-3 py-2.5 cursor-pointer transition-all duration-300 ${
                          isFuture ? "opacity-20 grayscale"
                          : isLatest
                            ? isErr ? "bg-danger/5 border-l-2 border-danger" : "bg-glow/5 border-l-2 border-glow"
                          : "opacity-70 hover:opacity-100 hover:bg-surface-2/50"
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <span className={`w-2 h-2 rounded-full shrink-0 ${isErr ? "bg-danger" : "bg-success"}`} />
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${
                            method === "POST" ? "text-warning" : method === "DELETE" ? "text-danger" : method === "PUT" ? "text-glow" : "text-dim"
                          }`}>
                            {method}
                          </span>
                          <span className={`text-[10px] font-mono font-bold ${isErr ? "text-danger" : "text-success"}`}>
                            {status || "ERR"}
                          </span>
                        </div>
                        <div className="ml-12">
                          <p className="text-xs font-mono text-lite/80 truncate leading-snug" title={url}>{shortPath}</p>
                          <p className="text-[10px] font-mono text-dim/60 truncate">{host}</p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <div className="flex-1 h-1.5 bg-surface-3/50 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${isErr ? "bg-danger" : isSlow ? "bg-warning" : "bg-glow"}`}
                                style={{ width: `${Math.min(Math.max((duration / 2000) * 100, 3), 100)}%` }}
                              />
                            </div>
                            <span className={`text-[10px] font-mono font-bold shrink-0 ${isErr ? "text-danger" : isSlow ? "text-warning" : "text-dim"}`}>
                              {formatMs(duration)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Network Tab */}
            {sidebarTab === "network" && (
              networkEvents.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>No network requests recorded</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {networkEvents.map((evt, i) => {
                    const offset = evt.timestamp - baseTs;
                    const status = evt.status as number;
                    const duration = (evt.duration as number) || 0;
                    const method = String(evt.method || "GET");
                    const url = String(evt.url || "");
                    const isErr = status >= 400 || status === 0;
                    const isSlow = duration > 1000;

                    const urlPath = url.split("?")[0];
                    const pathParts = urlPath.replace(/https?:\/\/[^/]+/, "").split("/").filter(Boolean);
                    const shortPath = pathParts.length > 2
                      ? "/.../" + pathParts.slice(-2).join("/")
                      : "/" + pathParts.join("/");
                    const host = url.match(/https?:\/\/([^/]+)/)?.[1] || "";

                    return (
                      <div
                        key={`net-${i}`}
                        onClick={() => gotoEvent(evt)}
                        className="px-3 py-2.5 cursor-pointer hover:bg-surface-2/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <span className={`w-2 h-2 rounded-full shrink-0 ${isErr ? "bg-danger" : "bg-success"}`} />
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${
                            method === "POST" ? "text-warning" : method === "DELETE" ? "text-danger" : method === "PUT" ? "text-glow" : "text-dim"
                          }`}>
                            {method}
                          </span>
                          <span className={`text-[10px] font-mono font-bold ${isErr ? "text-danger" : "text-success"}`}>
                            {status || "ERR"}
                          </span>
                        </div>
                        <div className="ml-12">
                          <p className="text-xs font-mono text-lite/80 truncate leading-snug" title={url}>{shortPath}</p>
                          <p className="text-[10px] font-mono text-dim/60 truncate">{host}</p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <div className="flex-1 h-1.5 bg-surface-3/50 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${isErr ? "bg-danger" : isSlow ? "bg-warning" : "bg-glow"}`}
                                style={{ width: `${Math.min(Math.max((duration / 2000) * 100, 3), 100)}%` }}
                              />
                            </div>
                            <span className={`text-[10px] font-mono font-bold shrink-0 ${isErr ? "text-danger" : isSlow ? "text-warning" : "text-dim"}`}>
                              {formatMs(duration)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Console Tab */}
            {sidebarTab === "console" && (
              consoleEvents.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>No console logs recorded</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {consoleEvents.map((evt, i) => {
                    const offset = evt.timestamp - baseTs;
                    const level = String(evt.level || "log");
                    const isWarn = level === "warn";
                    const isError = level === "error";
                    const color = isError ? "text-danger" : isWarn ? "text-warning" : "text-glow";

                    return (
                      <div
                        key={`con-${i}`}
                        onClick={() => gotoEvent(evt)}
                        className="px-3 py-2.5 cursor-pointer hover:bg-surface-2/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <svg className={`w-3 h-3 shrink-0 ${color}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <rect x="2" y="3" width="12" height="10" rx="1.5" />
                            <path d="M5 7l2 2 -2 2" strokeLinecap="round" strokeLinejoin="round" />
                            <path d="M9 11h3" strokeLinecap="round" />
                          </svg>
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${color}`}>
                            {level}
                          </span>
                        </div>
                        <div className="ml-12">
                          <p className="text-xs font-mono text-lite/80 leading-snug whitespace-pre-wrap">
                            {String(evt.message || "")}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Clicks Tab */}
            {sidebarTab === "clicks" && (
              clickEvents.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>No click events recorded</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {/* Click summary header */}
                  <div className="px-3 py-2 bg-surface-2/30">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-bold uppercase text-dim">Click Summary</span>
                      <button
                        onClick={() => setShowHeatmap(!showHeatmap)}
                        className={`text-[10px] px-2 py-1 rounded transition-colors ${
                          showHeatmap ? "bg-danger/20 text-danger" : "bg-surface-3 text-dim hover:text-lite"
                        }`}
                      >
                        {showHeatmap ? "Hide" : "Show"} Heatmap
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-surface-3/50 rounded px-2 py-1.5">
                        <div className="text-glow font-bold">{clickCount}</div>
                        <div className="text-dim/60 text-[10px]">Total Clicks</div>
                      </div>
                      <div className="bg-surface-3/50 rounded px-2 py-1.5">
                        <div className="text-lite font-bold">
                          {totalTime > 0 ? (clickCount / (totalTime / 60000)).toFixed(1) : 0}
                        </div>
                        <div className="text-dim/60 text-[10px]">Clicks/min</div>
                      </div>
                    </div>
                  </div>
                  {/* Click list */}
                  {clickEvents.map((evt, i) => {
                    const offset = evt.timestamp - baseTs;
                    const target = evt.target || "";
                    // Parse target to get element info
                    const tagMatch = target.match(/^(\w+)/);
                    const tag = tagMatch ? tagMatch[1] : "element";
                    const idMatch = target.match(/#([\w-]+)/);
                    const id = idMatch ? `#${idMatch[1]}` : "";
                    const classMatch = target.match(/\.([\w-]+)/);
                    const cls = classMatch ? `.${classMatch[1]}` : "";

                    return (
                      <div
                        key={`click-${i}`}
                        onClick={() => gotoEvent(evt)}
                        className="px-3 py-2 cursor-pointer hover:bg-surface-2/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <svg className="w-3 h-3 text-danger shrink-0" viewBox="0 0 24 24" fill="currentColor">
                            <circle cx="12" cy="12" r="4" />
                          </svg>
                          <span className="text-[10px] font-mono text-lite">
                            ({evt.x}, {evt.y})
                          </span>
                        </div>
                        {target && (
                          <div className="ml-12">
                            <p className="text-[10px] font-mono text-dim truncate" title={target}>
                              <span className="text-warning">{tag}</span>
                              {id && <span className="text-glow">{id}</span>}
                              {cls && <span className="text-dim/60">{cls}</span>}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>

          <div className="px-4 py-2 border-t border-surface-3 bg-surface-2/30 flex items-center justify-between text-[10px] text-dim">
            <span className="font-mono text-glow">{formatTime(currentTime)}</span>
            <span>
              {sidebarTab === "activity" && (
                <>
                  {errorCount} errors &middot; {networkCount} requests
                  {consoleCount > 0 && <> &middot; {consoleCount} logs</>}
                </>
              )}
              {sidebarTab === "network" && (
                <>
                  {networkCount} total &middot; {failedCount > 0 && <span className="text-danger">{failedCount} failed</span>}
                </>
              )}
              {sidebarTab === "console" && <>{consoleCount} logs</>}
              {sidebarTab === "clicks" && <>{clickCount} clicks</>}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
