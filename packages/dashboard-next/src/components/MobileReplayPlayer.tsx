"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { api } from "@/lib/api";
import type { SessionDetail } from "@/lib/types";
import { Pulse, DeviceMobile, Clock } from "@phosphor-icons/react";
import HlsReplayView from "@/components/HlsReplayView";

interface FrameEvent {
  type: "screen_snapshot" | "screen_diff";
  timestamp: number;
  x: number; y: number;
  width: number; height: number;
  format: string;
  data?: string;
  frame_ref?: string;
}

interface MobileReplayPlayerProps {
  sessionId: string;
  /** Pre-loaded from server component — skips client-side fetch */
  preloadedDetail?: SessionDetail | null;
  /** When true, replay starts playing automatically on first load. */
  autoplay?: boolean;
}

const SPEEDS = [0.5, 1, 2, 4];

function formatTime(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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

type SidebarTab = "activity" | "network" | "errors" | "touches" | "metrics";

export function MobileReplayPlayer({ sessionId, preloadedDetail, autoplay = false }: MobileReplayPlayerProps) {
  // ── Data loading state ──
  const [sessionDetail, setSessionDetail] = useState<SessionDetail | null>(preloadedDetail ?? null);
  const [loading, setLoading] = useState(!preloadedDetail);
  const [error, setError] = useState("");
  const [events, setEvents] = useState<unknown[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [downloadProgress, setDownloadProgress] = useState<{ loaded: number; total: number | null } | null>(null);
  const [creditBlocked, setCreditBlocked] = useState(false);
  const [creditInfo, setCreditInfo] = useState<{ credits: number; remaining: number; used: number; granted?: number; purchased?: number; total?: number } | null>(null);

  // ── Playback state ──
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [imgCache] = useState<Map<string, HTMLImageElement>>(new Map());
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("activity");
  const [activeTouches, setActiveTouches] = useState<Array<{ id: number; x: number; y: number; startTime: number; normalized?: boolean }>>([]);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState(0);
  const rafRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);
  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number } | null>(null);
  const [displayedFrameIdx, setDisplayedFrameIdx] = useState(-1);
  const timelineRef = useRef<HTMLDivElement>(null);
  const liveFeedRef = useRef<HTMLDivElement>(null);

  // ── Load session detail (only if not preloaded) ──
  useEffect(() => {
    if (preloadedDetail) return;
    api.getSession(sessionId)
      .then(setSessionDetail)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load session"))
      .finally(() => setLoading(false));
  }, [sessionId, preloadedDetail]);

  // ── Check credits ──
  useEffect(() => {
    if (!sessionDetail) return;
    const projectId = sessionDetail.session.project_id;
    api.getCredits(projectId).then((c) => {
      setCreditInfo(c);
      if (c.remaining <= 0) setCreditBlocked(true);
    }).catch(() => {});
  }, [sessionDetail]);

  // ── Load segments ──
  useEffect(() => {
    if (!sessionDetail) return;
    setEventsLoading(true);
    api.getAllSegmentData(sessionId, (loaded, total) => {
      setDownloadProgress({ loaded, total });
    })
      .then((allEvents) => {
        setEvents(allEvents);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load events"))
      .finally(() => setEventsLoading(false));
  }, [sessionId, sessionDetail]);

  // ── Auto-play on arrival from Super Galacha chat or intelligence page ──
  const autoplayFiredRef = useRef(false);
  useEffect(() => {
    if (!autoplay || autoplayFiredRef.current) return;
    if (eventsLoading || events.length === 0) return;
    autoplayFiredRef.current = true;
    setCurrentTime(0);
    setPlaying(true);
  }, [autoplay, eventsLoading, events.length]);


  // ── Derived session data ──
  const metadata = (sessionDetail?.session?.metadata as Record<string, unknown>) || {};
  const projectId = sessionDetail?.session?.project_id;
  const totalEvents = sessionDetail?.session?.total_events;
  const userIdentifier = sessionDetail?.session?.user_identifier;

  // ── Parse events into typed arrays ──
  const parsed = useMemo(() => {
    const frames: FrameEvent[] = [];
    const touches: Array<{ timestamp: number; x: number; y: number; action: string; normalized?: boolean }> = [];
    const errs: Array<{ timestamp: number; message: string; source?: string; stack?: string }> = [];
    const navs: Array<{ timestamp: number; screenName: string }> = [];
    const nets: Array<{ timestamp: number; method: string; url: string; status: number; duration: number }> = [];
    const metrics: Array<{ timestamp: number; memoryUsedMb: number; memoryTotalMb?: number; cpuUsage?: number; batteryLevel?: number; batteryCharging?: boolean; networkType?: string; fps?: number }> = [];
    const activity: Array<{ timestamp: number; label: string; color: string; type: string }> = [];

    events.forEach((e) => {
      const ev = e as Record<string, unknown>;
      const t = ev.type as string;
      if (t === "screen_snapshot" || t === "screen_diff") { if (ev.data || ev.frame_ref) frames.push(ev as unknown as FrameEvent); }
      else if (t === "touch") { touches.push(ev as never); if (ev.action === "press") activity.push({ timestamp: ev.timestamp as number, label: `Tap (${Math.round(ev.x as number)}, ${Math.round(ev.y as number)})`, color: "#3b82f6", type: "touch" }); }
      else if (t === "js_error") { errs.push(ev as never); activity.push({ timestamp: ev.timestamp as number, label: ev.message as string, color: "#ef4444", type: "error" }); }
      else if (t === "screen_view") { navs.push(ev as never); activity.push({ timestamp: ev.timestamp as number, label: ev.screenName as string, color: "#22c55e", type: "screen" }); }
      else if (t === "network_request") {
        const url = (ev.url as string) || "";
        const isSelf = ["api.galacha.me", "galacha.me/api/", "localhost:3001/api/v1/events"].some((h) => url.includes(h));
        if (!isSelf) {
          nets.push(ev as never);
          activity.push({ timestamp: ev.timestamp as number, label: `${ev.method} ${url.replace(/https?:\/\/[^/]+/, "")}`, color: (ev.status as number) >= 400 ? "#ef4444" : "#f59e0b", type: "network" });
        }
      }
      else if (t === "device_metrics") { metrics.push(ev as never); }
      else if (t === "custom") { activity.push({ timestamp: ev.timestamp as number, label: ev.name as string, color: "#a855f7", type: "custom" }); }
      else if (t === "identify") { activity.push({ timestamp: ev.timestamp as number, label: `${ev.userId}`, color: "#14b8a6", type: "user" }); }
      else if (t === "app_state_change") { activity.push({ timestamp: ev.timestamp as number, label: `App → ${ev.state}`, color: "#6b7280", type: "lifecycle" }); }
      else if (t === "app_launch") { activity.push({ timestamp: ev.timestamp as number, label: "App launched", color: "#8b5cf6", type: "launch" }); }
    });

    frames.sort((a, b) => a.timestamp - b.timestamp);
    activity.sort((a, b) => a.timestamp - b.timestamp);
    const allTs = [...frames.map(f => f.timestamp), ...activity.map(a => a.timestamp)];
    const start = allTs.length > 0 ? Math.min(...allTs) : 0;
    const end = allTs.length > 0 ? Math.max(...allTs) : 0;
    metrics.sort((a, b) => a.timestamp - b.timestamp);
    return { frames, touches, errs, navs, nets, metrics, activity, startTime: start, duration: end - start };
  }, [events]);

  const { frames, touches, errs, navs, nets, metrics, activity, startTime, duration } = parsed;

  // ── Frame loading & drawing ──

  // Dedupe in-flight loads — prevents ERR_INSUFFICIENT_RESOURCES when the player
  // re-runs prefetch effects at 60fps and tries to fetch the same frames repeatedly.
  const inflightRef = useRef<Map<string, Promise<HTMLImageElement | null>>>(new Map());

  const loadFrame = useCallback(async (frame: FrameEvent): Promise<HTMLImageElement | null> => {
    const key = frame.frame_ref || `f-${frame.timestamp}`;
    // Already cached? Return immediately.
    const cached = imgCache.get(key);
    if (cached) return cached;
    // Already in-flight? Return the existing promise.
    const existing = inflightRef.current.get(key);
    if (existing) return existing;

    const promise = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => { imgCache.set(key, img); inflightRef.current.delete(key); resolve(img); };
      img.onerror = () => { inflightRef.current.delete(key); resolve(null); };
      if (frame.data) {
        img.src = `data:image/${frame.format === "png" ? "png" : "jpeg"};base64,${frame.data}`;
      } else if (frame.frame_ref) {
        api.getFrame(sessionId, frame.frame_ref)
          .then(b => { img.src = URL.createObjectURL(b); })
          .catch(() => { inflightRef.current.delete(key); resolve(null); });
      } else {
        inflightRef.current.delete(key);
        resolve(null);
      }
    });
    inflightRef.current.set(key, promise);
    return promise;
  }, [sessionId, imgCache]);


  const getFrameAt = useCallback((time: number): FrameEvent | null => {
    const abs = startTime + time;
    let best: FrameEvent | null = null;
    for (const f of frames) { if (f.timestamp <= abs) best = f; else break; }
    return best;
  }, [frames, startTime]);

  const drawFrame = useCallback(async (time: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const frame = getFrameAt(time);
    if (!frame) return;
    const img = await loadFrame(frame);
    if (!img) return;
    if (frame.type === "screen_snapshot") {
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
        setCanvasDims({ w: frame.width, h: frame.height });
      }
      ctx.drawImage(img, 0, 0, frame.width, frame.height);
    } else {
      ctx.drawImage(img, frame.x, frame.y, frame.width, frame.height);
    }
  }, [getFrameAt, loadFrame]);

  // Touch overlays — tied to playback time (not frame index) so ripples fade smoothly
  // and actually disappear. Window: touches in the last 600ms of playback time.
  const RIPPLE_DURATION_MS = 600;
  const TRAIL_FADE_MS = 800;

  /** Group flat touch events into gestures: each gesture is press → moves → release. */
  type TouchPoint = { x: number; y: number; t: number; normalized?: boolean };
  type Gesture = {
    id: number;
    start: number;
    end: number;      // release timestamp (or last-seen for in-progress)
    points: TouchPoint[];
    released: boolean;
    dx: number;       // signed, normalized
    dy: number;
    direction: "up" | "down" | "left" | "right" | "tap";
  };

  const gestures: Gesture[] = useMemo(() => {
    const out: Gesture[] = [];
    let current: Gesture | null = null;
    for (const t of touches) {
      const tp: TouchPoint = { x: t.x, y: t.y, t: t.timestamp, normalized: t.normalized };
      if (t.action === "press") {
        // Close any open gesture (stray)
        if (current) { current.released = true; out.push(current); }
        current = {
          id: t.timestamp,
          start: t.timestamp,
          end: t.timestamp,
          points: [tp],
          released: false,
          dx: 0, dy: 0,
          direction: "tap",
        };
      } else if (t.action === "move") {
        if (current) { current.points.push(tp); current.end = t.timestamp; }
      } else if (t.action === "release") {
        if (current) {
          current.points.push(tp);
          current.end = t.timestamp;
          current.released = true;
          // Direction: signed delta, only classify as swipe if it moved
          // enough on the normalized scale (>5% of screen).
          const first = current.points[0];
          const last = current.points[current.points.length - 1];
          current.dx = last.x - first.x;
          current.dy = last.y - first.y;
          const magX = Math.abs(current.dx);
          const magY = Math.abs(current.dy);
          if (Math.max(magX, magY) > 0.05) {
            current.direction = magY > magX ? (current.dy > 0 ? "down" : "up") : (current.dx > 0 ? "right" : "left");
          }
          out.push(current);
          current = null;
        }
      }
    }
    if (current) out.push(current); // unreleased at end of recording
    return out;
  }, [touches]);
  useEffect(() => {
    if (!playing || currentTime >= duration) {
      setActiveTouches([]);
      return;
    }
    const abs = startTime + currentTime;
    const matched = touches.filter(
      t => t.action === "press" &&
        t.timestamp <= abs &&
        abs - t.timestamp <= RIPPLE_DURATION_MS
    );
    const recent = matched.slice(-3);
    setActiveTouches(
      recent.map(t => ({ id: t.timestamp, x: t.x, y: t.y, startTime: t.timestamp, normalized: t.normalized }))
    );
  }, [currentTime, touches, startTime, playing, duration]);


  // ── Playback loop (canvas mode) ──
  useEffect(() => {
    if (!playing) return;
    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const d = now - lastTickRef.current;
      lastTickRef.current = now;
      setCurrentTime(p => { const n = p + d * SPEEDS[speedIdx]; if (n >= duration) { setPlaying(false); return duration; } return n; });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, speedIdx, duration]);

  // Track last-drawn frame index to avoid redrawing the same frame on every RAF tick.
  const lastDrawnFrameRef = useRef<number>(-1);

  useEffect(() => {
    const abs = startTime + currentTime;
    let frameIdx = -1;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].timestamp <= abs) frameIdx = i;
      else break;
    }
    if (frameIdx !== lastDrawnFrameRef.current && frameIdx >= 0) {
      lastDrawnFrameRef.current = frameIdx;
      setDisplayedFrameIdx(frameIdx);
      drawFrame(currentTime);
    }
  }, [currentTime, frames, startTime, drawFrame]);

  // Prefetch all frames once when the list is ready — load with limited concurrency
  // to avoid exhausting the browser's connection pool.
  useEffect(() => {
    if (frames.length === 0) return;
    let cancelled = false;
    const CONCURRENCY = 4;
    let idx = 0;
    const worker = async () => {
      while (!cancelled && idx < frames.length) {
        const i = idx++;
        await loadFrame(frames[i]);
      }
    };
    const workers = Array.from({ length: CONCURRENCY }, () => worker());
    Promise.all(workers).catch(() => {});
    return () => { cancelled = true; };
  }, [frames, loadFrame]);

  const currentScreen = useMemo(() => {
    const abs = startTime + currentTime;
    let s = "";
    for (const n of navs) { if (n.timestamp <= abs) s = n.screenName; }
    return s;
  }, [currentTime, navs, startTime]);

  const deviceMeta = metadata.device as Record<string, unknown> | undefined;
  const screenW = (deviceMeta?.screenWidth as number) || (metadata.screenWidth as number) || 390;
  const screenH = (deviceMeta?.screenHeight as number) || (metadata.screenHeight as number) || 844;

  // ── Seek helpers ──

  const seekTo = useCallback((time: number) => {
    setCurrentTime(Math.max(0, Math.min(duration, time)));
    setPlaying(false);
    lastDrawnFrameRef.current = -1;
  }, [duration]);

  const seekBy = useCallback((deltaMs: number) => {
    setCurrentTime(prev => Math.max(0, Math.min(duration, prev + deltaMs)));
    setPlaying(false);
    lastDrawnFrameRef.current = -1;
  }, [duration]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(pct * duration);
  };

  const handleTimelineHover = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverTime(pct * duration);
    setHoverX(e.clientX - rect.left);
  };

  const handleToggle = () => {
    if (playing) {
      setPlaying(false);
      setActiveTouches([]);
    } else {
      if (currentTime >= duration) {
        setCurrentTime(0);
        lastDrawnFrameRef.current = -1;
      }
      setPlaying(true);
    }
  };

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      switch (e.key) {
        case " ":
          e.preventDefault();
          handleToggle();
          break;
        case "ArrowLeft":
          e.preventDefault();
          seekBy(e.shiftKey ? -10000 : -5000);
          break;
        case "ArrowRight":
          e.preventDefault();
          seekBy(e.shiftKey ? 10000 : 5000);
          break;
        case "ArrowUp":
          e.preventDefault();
          setSpeedIdx(i => (i + 1) % SPEEDS.length);
          break;
        case "ArrowDown":
          e.preventDefault();
          setSpeedIdx(i => (i - 1 + SPEEDS.length) % SPEEDS.length);
          break;
        case "0":
        case "Home":
          e.preventDefault();
          seekTo(0);
          break;
        case "End":
          e.preventDefault();
          seekTo(duration);
          break;
        case "f":
        case "F":
          if (!e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            const root = document.querySelector("[data-player-root]");
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
            else root?.requestFullscreen().catch(() => {});
          }
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration, seekBy, seekTo]);

  // Auto-scroll live feed
  useEffect(() => {
    if (!liveFeedRef.current) return;
    const items = liveFeedRef.current.querySelectorAll("[data-live-active='true']");
    const lastActive = items[items.length - 1];
    if (lastActive) lastActive.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [currentTime]);

  // ── Computed values ──

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const timeTicks = getTimeTicks(duration);
  const errorCount = errs.length;
  const networkCount = nets.length;
  const failedCount = nets.filter(n => n.status >= 400).length;
  const touchCount = touches.filter(t => t.action === "press").length;

  const errorMarkers = errs
    .map(e => ({ pct: ((e.timestamp - startTime) / duration) * 100, evt: e }))
    .filter(m => m.pct >= 0 && m.pct <= 100);

  const failedNetMarkers = nets
    .filter(n => n.status >= 400)
    .map(n => ({ pct: ((n.timestamp - startTime) / duration) * 100, evt: n }))
    .filter(m => m.pct >= 0 && m.pct <= 100);

  const touchPresses = touches.filter(t => t.action === "press");

  /**
   * Convert a touch event's coordinates to display pixels on the canvas.
   * Handles two formats:
   *  - normalized: touch.x/y are [0-1] ratios (v0.7.9+)
   *  - legacy: touch.x/y are raw native pixels (older SDKs)
   */
  const touchToDisplay = useCallback((touch: { x: number; y: number; normalized?: boolean }, canvas: HTMLCanvasElement): { px: number; py: number } => {
    if (touch.normalized) {
      return { px: touch.x * canvas.clientWidth, py: touch.y * canvas.clientHeight };
    }
    // Legacy raw pixels fallback
    const screenScale = (deviceMeta?.screenScale as number) || 3;
    const nativeW = screenW * screenScale;
    const nativeH = screenH * screenScale;
    return {
      px: (touch.x / nativeW) * canvas.clientWidth,
      py: (touch.y / nativeH) * canvas.clientHeight,
    };
  }, [deviceMeta, screenW, screenH]);

  // ── Touch ripple renderer — smooth 60fps fade tied to playback time ──
  const renderTouchRipples = () => {
    if (activeTouches.length === 0) return null;

    const abs = startTime + currentTime;

    return activeTouches.map((touch) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;

      // Age 0 at tap time, 1 after RIPPLE_DURATION_MS — beyond, not rendered.
      const age = (abs - touch.startTime) / RIPPLE_DURATION_MS;
      if (age < 0 || age > 1) return null;

      const { px, py } = touchToDisplay(touch, canvas);
      if (px < 0 || py < 0 || px > canvas.clientWidth || py > canvas.clientHeight) return null;

      // Eased expansion for nicer feel
      const eased = 1 - Math.pow(1 - age, 2);
      const rippleScale = 1 + eased * 2.8;
      const opacity = Math.max(0, 1 - age);

      // Single purple ring that expands and fades
      const size = 40;
      return (
        <div
          key={touch.id}
          className="pointer-events-none absolute"
          style={{
            left: px,
            top: py,
            width: size,
            height: size,
            borderRadius: "50%",
            border: `2.5px solid rgba(168,85,247,${opacity})`,
            boxShadow: `0 0 16px rgba(168,85,247,${opacity * 0.6})`,
            transform: `translate(-50%, -50%) scale(${rippleScale})`,
            zIndex: 5,
          }}
        />
      );
    });
  };

  // ── Touch trail renderer — stroke path following each gesture, with direction arrow ──
  const renderTouchTrails = () => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const abs = startTime + currentTime;

    // Active gestures: in-progress OR released within TRAIL_FADE_MS
    const active = gestures.filter(g => {
      if (g.start > abs) return false;
      if (!g.released) return g.end >= abs - 200;
      return abs - g.end <= TRAIL_FADE_MS;
    });
    if (active.length === 0) return null;

    return (
      <svg
        className="pointer-events-none absolute inset-0"
        width={canvas.clientWidth}
        height={canvas.clientHeight}
        style={{ zIndex: 4 }}
      >
        {active.map(g => {
          // Build path from points that have been reached by current playback time.
          const reached = g.points.filter(p => p.t <= abs);
          if (reached.length === 0) return null;
          const pts = reached.map(p => touchToDisplay(p, canvas)).map(d => ({ x: d.px, y: d.py }));
          if (pts.length === 0) return null;
          const d = pts.reduce((acc, p, i) => acc + (i === 0 ? `M${p.x},${p.y}` : ` L${p.x},${p.y}`), "");

          const fadeAge = g.released ? Math.max(0, (abs - g.end) / TRAIL_FADE_MS) : 0;
          const opacity = Math.max(0, 1 - fadeAge);

          const last = pts[pts.length - 1];
          const showArrow = g.released && g.direction !== "tap" && pts.length > 1;
          const arrowRot = {
            up: -90, down: 90, left: 180, right: 0, tap: 0,
          }[g.direction];

          return (
            <g key={g.id} style={{ opacity }}>
              <path
                d={d}
                fill="none"
                stroke="rgba(168,85,247,0.95)"
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: "drop-shadow(0 0 6px rgba(168,85,247,0.6))" }}
              />
              {showArrow && (
                <g transform={`translate(${last.x},${last.y}) rotate(${arrowRot})`}>
                  <circle r={14} fill="rgba(168,85,247,0.25)" stroke="rgba(168,85,247,1)" strokeWidth={2} />
                  <path d="M -4 -5 L 5 0 L -4 5 Z" fill="rgba(255,255,255,0.95)" />
                </g>
              )}
            </g>
          );
        })}
      </svg>
    );
  };

  // ── Touch heatmap renderer — aggregated density map ──
  const renderHeatmap = () => {
    const canvas = canvasRef.current;
    if (!canvas || touchPresses.length === 0) return null;

    return (
      <>
        {/* Dark overlay */}
        <div className="absolute inset-0 pointer-events-none" style={{ background: "rgba(0,0,0,0.25)", zIndex: 4 }} />
        {/* Heatmap points */}
        {touchPresses.map((t, i) => {
          const { px, py } = touchToDisplay(t, canvas);
          if (px < 0 || py < 0 || px > canvas.clientWidth || py > canvas.clientHeight) return null;

          // Count nearby touches for intensity
          const nearby = touchPresses.filter((o) => {
            const other = touchToDisplay(o, canvas);
            return Math.abs(other.px - px) < 40 && Math.abs(other.py - py) < 40;
          }).length;
          const intensity = Math.min(nearby / 3, 1);
          const size = 50 + intensity * 40;

          return (
            <div
              key={`h-${i}`}
              className="absolute rounded-full pointer-events-none"
              style={{
                left: px, top: py, width: size, height: size,
                transform: "translate(-50%, -50%)",
                background: `radial-gradient(circle, rgba(239,68,68,${0.5 + intensity * 0.4}) 0%, rgba(239,68,68,0) 70%)`,
                boxShadow: `0 0 ${15 + intensity * 20}px rgba(239,68,68,${0.4 + intensity * 0.3})`,
                zIndex: 5,
              }}
              title={`Tap (${Math.round(t.x)}, ${Math.round(t.y)})`}
            />
          );
        })}
        {/* Legend */}
        <div className="absolute bottom-2 left-2 bg-black/70 backdrop-blur-sm rounded-lg px-2 py-1.5 text-[10px] text-white" style={{ zIndex: 6 }}>
          <div className="flex items-center gap-1.5 mb-0.5">
            <div className="w-2.5 h-2.5 rounded-full bg-red-500/40" />
            <span>Low</span>
            <div className="w-2.5 h-2.5 rounded-full bg-red-500/80 ml-1" />
            <span>High</span>
          </div>
          <div className="text-white/60">{touchPresses.length} taps</div>
        </div>
      </>
    );
  };

  // ── Render states ──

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
          <a href={projectId ? `/projects/${projectId}` : "/projects"} className="btn-secondary">Back to Sessions</a>
        </div>
      </div>
    );
  }

  if (creditBlocked) {
    const total = creditInfo?.total ?? creditInfo?.credits ?? 0;
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="max-w-[340px] w-full mx-4 text-center">
          <p className="text-[11px] tracking-[.15em] uppercase mb-3" style={{ color: "var(--t-text-faint)" }}>
            0 / {total.toLocaleString()} remaining
          </p>
          <p className="text-[15px] mb-2" style={{ color: "var(--t-text)" }}>
            Session balance exhausted.
          </p>
          <p className="text-[12px] mb-6" style={{ color: "var(--t-text-muted)" }}>
            Top up to continue recording — credits never expire.
          </p>
          <div className="flex gap-2 justify-center">
            <a href="/upgrade" className="px-5 py-2 rounded-lg text-[12px] font-medium no-underline" style={{ background: "var(--t-glow)", color: "#fff" }}>
              Buy More Sessions
            </a>
            <a href={projectId ? `/projects/${projectId}` : "/projects"} className="px-5 py-2 rounded-lg text-[12px] font-medium no-underline" style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-separator)" }}>
              Sessions
            </a>
          </div>
        </div>
      </div>
    );
  }

  // ── Full layout — matches web ReplayPlayer ──

  return (
    <div className="animate-fade-in" data-player-root>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <a href={projectId ? `/projects/${projectId}` : "/projects"} className="text-dim hover:text-lite text-sm mb-1 inline-flex items-center gap-1 transition-colors">
            <svg className="w-4 h-4" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10 12L6 8l4-4" />
            </svg>
            Back to Sessions
          </a>
          <h2 className="text-xl font-bold">
            Session <span className="text-glow font-mono">{sessionId.slice(0, 8)}</span>
          </h2>
          <p className="text-dim text-sm mt-0.5">
            {totalEvents ?? events.length} events
            {duration > 0 && <> &middot; {formatTime(duration)} duration</>}
            {(deviceMeta?.deviceModel ?? metadata.deviceModel) ? (
              <> &middot; {String(deviceMeta?.deviceModel ?? metadata.deviceModel)}</>
            ) : null}
            {userIdentifier && (
              <> &middot; <span className="text-glow">{userIdentifier}</span></>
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
      <div className="mb-4 p-3 bg-surface-1 border border-surface-3 rounded-xl flex flex-wrap items-center gap-4 text-xs">
        {/* Device Model */}
        <div className="flex items-center gap-2">
          <DeviceMobile weight="duotone" size={16} className="text-glow" />
          <span className="text-lite">
            {String(deviceMeta?.deviceModel || metadata.deviceModel || "Mobile Device")}
          </span>
        </div>

        {/* OS */}
        {(deviceMeta?.platform ?? deviceMeta?.osVersion) ? (
          <div className="flex items-center gap-2">
            <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M2 12h20M12 2c2.5 2.5 4 6 4 10s-1.5 7.5-4 10c-2.5-2.5-4-6-4-10s1.5-7.5 4-10" />
            </svg>
            <span className="text-dim">
              {String(deviceMeta?.platform || "")} {String(deviceMeta?.osVersion || "")}
            </span>
          </div>
        ) : null}

        {/* Screen Size */}
        <div className="flex items-center gap-2">
          <svg className="w-4 h-4 text-dim" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="5" y="2" width="14" height="20" rx="2" />
            <path d="M12 18h.01" />
          </svg>
          <span className="text-dim">{screenW} &times; {screenH}</span>
        </div>

        {/* Current Screen */}
        {currentScreen && (
          <div className="flex items-center gap-2">
            <Pulse weight="duotone" size={16} className="text-dim" />
            <span className="text-glow">{currentScreen}</span>
          </div>
        )}

        {/* Stats */}
        <div className="flex items-center gap-2">
          <Clock weight="duotone" size={16} className="text-dim" />
          <span className="text-dim">{frames.length} frames &middot; {touchCount} taps</span>
        </div>
      </div>

      {/* Main layout: Player (left) + Live Feed (right) */}
      <div className="flex gap-4" style={{ height: "calc(100vh - 180px)", minHeight: 520 }}>
        {/* Player + Controls */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Player viewport */}
          <div
            className="rounded-xl overflow-hidden border border-surface-3 flex-1 relative bg-black"
            style={{ minHeight: 0 }}
          >
            <div className="absolute inset-0 flex items-center justify-center">
              {eventsLoading ? (
                <div className="text-center w-64">
                  <div className="w-10 h-10 border-2 border-glow/30 border-t-glow rounded-full animate-spin mx-auto mb-4" />
                  <p className="text-sm font-medium text-dim mb-2">
                    {downloadProgress ? "Downloading session..." : "Preparing replay..."}
                  </p>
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
              ) : sessionDetail?.session.render_state === "done" && sessionDetail.session.replay_video_path ? (
                <div className="relative overflow-hidden rounded-lg" style={{ aspectRatio: `${screenW} / ${screenH}`, maxHeight: "100%", maxWidth: 380 }}>
                  <HlsReplayView
                    src={`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1"}/sessions/${sessionId}/replay/index.m3u8`}
                    className="absolute inset-0 w-full h-full"
                  />
                </div>
              ) : frames.length > 0 ? (
                <div className="relative overflow-hidden rounded-lg" style={{ aspectRatio: `${screenW} / ${screenH}`, maxHeight: "100%", maxWidth: 380 }}>
                  <canvas ref={canvasRef} className="w-full h-full" style={{ objectFit: "contain", display: "block" }} />
                  {showHeatmap ? renderHeatmap() : (<>{renderTouchTrails()}{renderTouchRipples()}</>)}
                </div>
              ) : (
                <div className="text-center">
                  <DeviceMobile weight="duotone" size={40} className="mx-auto mb-3 text-dim" />
                  <p className="text-sm text-dim">{events.length > 0 ? "No screen frames recorded" : "No data"}</p>
                  <p className="text-xs mt-1 text-dim/60">{events.length} events captured</p>
                </div>
              )}
            </div>
          </div>

          {/* Controls */}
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
              aria-valuemax={duration}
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
                    title={`Error: ${String(m.evt.message || "JS Error")} at ${formatTime(m.evt.timestamp - startTime)}`}
                    onClick={(e) => { e.stopPropagation(); seekTo(m.evt.timestamp - startTime); }}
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
                    title={`${m.evt.method} ${String(m.evt.url).split("?")[0]} → ${m.evt.status}`}
                    onClick={(e) => { e.stopPropagation(); seekTo(m.evt.timestamp - startTime); }}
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
                  <span className="absolute left-0 text-[9px] font-mono text-dim/50">0:00</span>
                  {timeTicks.map((t) => {
                    const pct = (t / duration) * 100;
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
                  <span className="absolute right-0 text-[9px] font-mono text-dim/50">{formatTime(duration)}</span>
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
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>

              <div className="flex items-center gap-3">
                {/* Heatmap toggle */}
                {touchPresses.length > 0 && (
                  <button
                    onClick={() => setShowHeatmap(!showHeatmap)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      showHeatmap
                        ? "bg-danger/20 text-danger border border-danger/30"
                        : "bg-surface-3 hover:bg-surface-4 text-dim"
                    }`}
                    title="Toggle touch heatmap"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="12" r="3" />
                      <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.5" />
                      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.3" />
                    </svg>
                    {touchPresses.length}
                  </button>
                )}

                {/* Keyboard shortcuts hint */}
                <div className="hidden md:flex items-center gap-1.5 text-dim/40 text-[10px]">
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">Space</kbd>
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">&larr;</kbd>
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">&rarr;</kbd>
                  <kbd className="px-1 py-0.5 rounded bg-surface-3/50 font-mono">F</kbd>
                </div>

                {/* Speed control */}
                <button
                  onClick={() => setSpeedIdx((speedIdx + 1) % SPEEDS.length)}
                  className="px-2.5 py-1 rounded-md text-xs font-bold transition-colors bg-surface-3 hover:bg-surface-4 text-dim"
                  aria-label="Change playback speed (↑/↓)"
                  title="Change speed (↑/↓)"
                >
                  {SPEEDS[speedIdx]}x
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
                onClick={() => setSidebarTab("errors")}
                className={`flex-1 px-2 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  sidebarTab === "errors"
                    ? "bg-glow/20 text-glow"
                    : "text-dim hover:text-lite hover:bg-surface-3"
                }`}
              >
                Errors
                <span className="ml-1 text-[9px] opacity-60">({errorCount})</span>
              </button>
              <button
                onClick={() => setSidebarTab("touches")}
                className={`flex-1 px-2 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  sidebarTab === "touches"
                    ? "bg-glow/20 text-glow"
                    : "text-dim hover:text-lite hover:bg-surface-3"
                }`}
              >
                Touches
                <span className="ml-1 text-[9px] opacity-60">({touchCount})</span>
              </button>
              <button
                onClick={() => setSidebarTab("metrics")}
                className={`flex-1 px-2 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${
                  sidebarTab === "metrics"
                    ? "bg-glow/20 text-glow"
                    : "text-dim hover:text-lite hover:bg-surface-3"
                }`}
              >
                Perf
                <span className="ml-1 text-[9px] opacity-60">({metrics.length})</span>
              </button>
            </div>
          </div>

          <div ref={liveFeedRef} className="flex-1 overflow-y-auto">
            {/* Activity Tab — mixed feed of all events */}
            {sidebarTab === "activity" && (
              activity.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>Events will appear here during playback</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {activity.map((evt, i) => {
                    const offset = evt.timestamp - startTime;
                    const isVisible = offset <= currentTime + 500;
                    const isLatest = isVisible && (i === activity.length - 1 || (activity[i + 1].timestamp - startTime) > currentTime + 500);
                    const isFuture = !isVisible;

                    const typeColors: Record<string, string> = {
                      error: "bg-danger/10 border-danger",
                      network: "bg-glow/5 border-glow",
                      screen: "bg-success/5 border-success",
                      touch: "bg-blue-500/5 border-blue-500",
                    };
                    const bgColor = typeColors[evt.type] || "bg-glow/5 border-glow";

                    return (
                      <div
                        key={`a-${i}`}
                        data-live-active={isLatest ? "true" : undefined}
                        onClick={() => seekTo(offset)}
                        className={`px-3 py-2.5 cursor-pointer transition-all duration-300 ${
                          isFuture ? "opacity-20 grayscale"
                          : isLatest ? `${bgColor} border-l-2`
                          : "opacity-70 hover:opacity-100 hover:bg-surface-2/50"
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: evt.color }} />
                          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: evt.color }}>
                            {evt.type}
                          </span>
                        </div>
                        <div className="ml-12">
                          <p className="text-xs text-lite/80 leading-snug truncate">{evt.label}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Network Tab */}
            {sidebarTab === "network" && (
              nets.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>No network requests recorded</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {nets.map((evt, i) => {
                    const offset = evt.timestamp - startTime;
                    const isErr = evt.status >= 400 || evt.status === 0;
                    const isSlow = evt.duration > 1000;
                    const url = evt.url || "";
                    const urlPath = url.split("?")[0];
                    const pathParts = urlPath.replace(/https?:\/\/[^/]+/, "").split("/").filter(Boolean);
                    const shortPath = pathParts.length > 2
                      ? "/.../" + pathParts.slice(-2).join("/")
                      : "/" + pathParts.join("/");
                    const host = url.match(/https?:\/\/([^/]+)/)?.[1] || "";

                    return (
                      <div
                        key={`net-${i}`}
                        onClick={() => seekTo(offset)}
                        className="px-3 py-2.5 cursor-pointer hover:bg-surface-2/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <span className={`w-2 h-2 rounded-full shrink-0 ${isErr ? "bg-danger" : "bg-success"}`} />
                          <span className={`text-[10px] font-bold uppercase tracking-wider ${
                            evt.method === "POST" ? "text-warning" : evt.method === "DELETE" ? "text-danger" : evt.method === "PUT" ? "text-glow" : "text-dim"
                          }`}>
                            {evt.method}
                          </span>
                          <span className={`text-[10px] font-mono font-bold ${isErr ? "text-danger" : "text-success"}`}>
                            {evt.status || "ERR"}
                          </span>
                        </div>
                        <div className="ml-12">
                          <p className="text-xs font-mono text-lite/80 truncate leading-snug" title={url}>{shortPath}</p>
                          <p className="text-[10px] font-mono text-dim/60 truncate">{host}</p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <div className="flex-1 h-1.5 bg-surface-3/50 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${isErr ? "bg-danger" : isSlow ? "bg-warning" : "bg-glow"}`}
                                style={{ width: `${Math.min(Math.max((evt.duration / 2000) * 100, 3), 100)}%` }}
                              />
                            </div>
                            <span className={`text-[10px] font-mono font-bold shrink-0 ${isErr ? "text-danger" : isSlow ? "text-warning" : "text-dim"}`}>
                              {formatMs(evt.duration)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Errors Tab */}
            {sidebarTab === "errors" && (
              errs.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>No errors recorded</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {errs.map((evt, i) => {
                    const offset = evt.timestamp - startTime;
                    return (
                      <div
                        key={`err-${i}`}
                        onClick={() => seekTo(offset)}
                        className="px-3 py-2.5 cursor-pointer hover:bg-surface-2/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <span className="w-2 h-2 rounded-full bg-danger shrink-0" />
                          <span className="text-[10px] font-bold uppercase text-danger tracking-wider">Error</span>
                        </div>
                        <div className="ml-12">
                          <p className="text-xs text-danger font-medium leading-snug">{evt.message}</p>
                          {evt.source && (
                            <p className="text-[10px] font-mono text-dim mt-0.5 truncate">{evt.source}</p>
                          )}
                          {evt.stack && (
                            <pre className="text-[10px] font-mono text-dim/60 mt-1 whitespace-pre-wrap line-clamp-2 leading-tight">
                              {evt.stack.split("\n").slice(0, 2).join("\n")}
                            </pre>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Touches Tab */}
            {sidebarTab === "touches" && (
              touchPresses.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>No touch events recorded</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {/* Touch summary header */}
                  <div className="px-3 py-2 bg-surface-2/30">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-bold uppercase text-dim">Touch Summary</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="bg-surface-3/50 rounded px-2 py-1.5">
                        <div className="text-glow font-bold">{touchCount}</div>
                        <div className="text-dim/60 text-[10px]">Total Taps</div>
                      </div>
                      <div className="bg-surface-3/50 rounded px-2 py-1.5">
                        <div className="text-lite font-bold">
                          {duration > 0 ? (touchCount / (duration / 60000)).toFixed(1) : 0}
                        </div>
                        <div className="text-dim/60 text-[10px]">Taps/min</div>
                      </div>
                    </div>
                  </div>
                  {/* Touch list */}
                  {touchPresses.map((evt, i) => {
                    const offset = evt.timestamp - startTime;
                    let screenAtTouch = "";
                    for (const n of navs) { if (n.timestamp <= evt.timestamp) screenAtTouch = n.screenName; }

                    return (
                      <div
                        key={`touch-${i}`}
                        onClick={() => seekTo(offset)}
                        className="px-3 py-2 cursor-pointer hover:bg-surface-2/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <svg className="w-3 h-3 text-blue-400 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                            <circle cx="12" cy="12" r="4" />
                          </svg>
                          <span className="text-[10px] font-mono text-lite">
                            ({Math.round(evt.x)}, {Math.round(evt.y)})
                          </span>
                        </div>
                        {screenAtTouch && (
                          <div className="ml-12">
                            <p className="text-[10px] font-mono text-dim truncate">
                              <span className="text-success">{screenAtTouch}</span>
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* Metrics Tab — device performance over time */}
            {sidebarTab === "metrics" && (
              metrics.length === 0 ? (
                <div className="flex items-center justify-center h-full text-dim text-sm">
                  <p>No performance data recorded</p>
                </div>
              ) : (
                <div className="divide-y divide-surface-3/30">
                  {/* Summary stats */}
                  <div className="px-3 py-2 bg-surface-2/30">
                    <span className="text-[10px] font-bold uppercase text-dim">Performance Summary</span>
                    <div className="grid grid-cols-3 gap-2 mt-2 text-xs">
                      <div className="bg-surface-3/50 rounded px-2 py-1.5">
                        <div className="text-glow font-bold">
                          {metrics.length > 0 ? Math.round(metrics.reduce((s, m) => s + (m.fps || 0), 0) / metrics.length) : 0}
                        </div>
                        <div className="text-dim/60 text-[10px]">Avg FPS</div>
                      </div>
                      <div className="bg-surface-3/50 rounded px-2 py-1.5">
                        <div className="text-lite font-bold">
                          {metrics.length > 0 ? Math.round(metrics.reduce((s, m) => s + m.memoryUsedMb, 0) / metrics.length) : 0}MB
                        </div>
                        <div className="text-dim/60 text-[10px]">Avg Memory</div>
                      </div>
                      <div className="bg-surface-3/50 rounded px-2 py-1.5">
                        <div className="text-lite font-bold">
                          {metrics[metrics.length - 1]?.batteryLevel != null
                            ? `${Math.round((metrics[metrics.length - 1].batteryLevel!) * 100)}%`
                            : "N/A"}
                        </div>
                        <div className="text-dim/60 text-[10px]">Battery</div>
                      </div>
                    </div>
                  </div>
                  {/* Metrics timeline */}
                  {metrics.map((m, i) => {
                    const offset = m.timestamp - startTime;
                    const fpsColor = (m.fps || 60) >= 50 ? "text-success" : (m.fps || 60) >= 30 ? "text-warning" : "text-danger";
                    const memColor = m.memoryUsedMb > 300 ? "text-danger" : m.memoryUsedMb > 150 ? "text-warning" : "text-dim";

                    return (
                      <div
                        key={`m-${i}`}
                        onClick={() => seekTo(offset)}
                        className="px-3 py-2 cursor-pointer hover:bg-surface-2/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-mono text-dim w-10 shrink-0">{formatTime(offset)}</span>
                          <span className={`text-[10px] font-bold ${fpsColor}`}>{m.fps || "?"}fps</span>
                          <span className={`text-[10px] font-mono ${memColor}`}>{m.memoryUsedMb}MB</span>
                          {m.batteryLevel != null && (
                            <span className="text-[10px] text-dim">
                              {Math.round(m.batteryLevel * 100)}%{m.batteryCharging ? "⚡" : ""}
                            </span>
                          )}
                        </div>
                        <div className="ml-12 flex items-center gap-3">
                          {m.networkType && (
                            <span className="text-[9px] px-1.5 rounded bg-surface-3/50 text-dim">{m.networkType}</span>
                          )}
                          {/* Mini FPS bar */}
                          <div className="flex-1 h-1 bg-surface-3/50 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${(m.fps || 60) >= 50 ? "bg-success" : (m.fps || 60) >= 30 ? "bg-warning" : "bg-danger"}`}
                              style={{ width: `${Math.min(100, ((m.fps || 60) / 60) * 100)}%` }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>

          {/* Footer status */}
          <div className="px-4 py-2 border-t border-surface-3 bg-surface-2/30 flex items-center justify-between text-[10px] text-dim">
            <span className="font-mono text-glow">{formatTime(currentTime)}</span>
            <span>
              {sidebarTab === "activity" && (
                <>
                  {errorCount} errors &middot; {networkCount} requests
                  {touchCount > 0 && <> &middot; {touchCount} taps</>}
                </>
              )}
              {sidebarTab === "network" && (
                <>
                  {networkCount} total{failedCount > 0 && <> &middot; <span className="text-danger">{failedCount} failed</span></>}
                </>
              )}
              {sidebarTab === "errors" && <>{errorCount} errors</>}
              {sidebarTab === "touches" && <>{touchCount} taps</>}
              {sidebarTab === "metrics" && <>{metrics.length} samples</>}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
