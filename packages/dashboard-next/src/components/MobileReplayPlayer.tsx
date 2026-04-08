"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { api } from "@/lib/api";
import {
  Play, Pause, SkipForward, SkipBack, Smartphone,
  AlertTriangle, Globe, MousePointer, Navigation,
} from "lucide-react";

interface FrameEvent {
  type: "screen_snapshot" | "screen_diff";
  timestamp: number;
  x: number;
  y: number;
  width: number;
  height: number;
  format: string;
  data?: string; // inline base64
  frame_ref?: string; // stored frame reference
}

interface MobileReplayPlayerProps {
  sessionId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  events: any[];
  metadata: Record<string, unknown>;
}

const SPEEDS = [0.5, 1, 2, 4];

function formatTimeShort(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function formatTimeAgo(ts: number, start: number) {
  const diff = ts - start;
  if (diff < 0) return "0:00";
  return formatTimeShort(diff);
}

export function MobileReplayPlayer({ sessionId, events, metadata }: MobileReplayPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [imageCache] = useState<Map<string, HTMLImageElement>>(new Map());
  const rafRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);

  // Parse all events
  const { frames, touches, errors, navs, networkEvts, customEvts, allActivityEvents, startTime, duration } = useMemo(() => {
    const f: FrameEvent[] = [];
    const t: Array<{ timestamp: number; x: number; y: number; action: string }> = [];
    const errs: Array<{ timestamp: number; message: string }> = [];
    const navList: Array<{ timestamp: number; screenName: string }> = [];
    const nets: Array<{ timestamp: number; method: string; url: string; status: number; duration: number }> = [];
    const customs: Array<{ timestamp: number; name: string }> = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const activity: Array<{ timestamp: number; type: string; label: string; color: string; icon: string; detail?: any }> = [];

    events.forEach((e) => {
      const type = e.type as string;
      if (type === "screen_snapshot" || type === "screen_diff") {
        if (e.data || e.frame_ref) f.push(e as FrameEvent);
      } else if (type === "touch") {
        t.push({ timestamp: e.timestamp, x: e.x, y: e.y, action: e.action });
        if (e.action === "press") activity.push({ timestamp: e.timestamp, type: "touch", label: `Tap (${Math.round(e.x)}, ${Math.round(e.y)})`, color: "#3b82f6", icon: "touch" });
      } else if (type === "js_error") {
        errs.push({ timestamp: e.timestamp, message: e.message });
        activity.push({ timestamp: e.timestamp, type: "error", label: e.message, color: "#ef4444", icon: "error" });
      } else if (type === "screen_view") {
        navList.push({ timestamp: e.timestamp, screenName: e.screenName });
        activity.push({ timestamp: e.timestamp, type: "nav", label: e.screenName, color: "#22c55e", icon: "nav" });
      } else if (type === "network_request") {
        nets.push({ timestamp: e.timestamp, method: e.method, url: e.url, status: e.status, duration: e.duration });
        activity.push({ timestamp: e.timestamp, type: "network", label: `${e.method} ${e.url?.replace(/https?:\/\/[^/]+/, "") || "/"}`, color: "#f59e0b", icon: "network", detail: e });
      } else if (type === "custom") {
        customs.push({ timestamp: e.timestamp, name: e.name });
        activity.push({ timestamp: e.timestamp, type: "custom", label: e.name, color: "#a855f7", icon: "custom" });
      } else if (type === "identify") {
        activity.push({ timestamp: e.timestamp, type: "identify", label: `Identified: ${e.userId}`, color: "#14b8a6", icon: "identify" });
      } else if (type === "app_state_change") {
        activity.push({ timestamp: e.timestamp, type: "lifecycle", label: `App → ${e.state}`, color: "#6b7280", icon: "lifecycle" });
      }
    });

    f.sort((a, b) => a.timestamp - b.timestamp);
    activity.sort((a, b) => a.timestamp - b.timestamp);

    const start = f.length > 0 ? f[0].timestamp : (activity.length > 0 ? activity[0].timestamp : 0);
    const allTimestamps = [...f.map(x => x.timestamp), ...activity.map(x => x.timestamp)];
    const end = allTimestamps.length > 0 ? Math.max(...allTimestamps) : 0;

    return {
      frames: f, touches: t, errors: errs, navs: navList,
      networkEvts: nets, customEvts: customs, allActivityEvents: activity,
      startTime: start, duration: end - start,
    };
  }, [events]);

  // Load frame image (supports both inline base64 and frame_ref)
  const loadFrame = useCallback(async (frame: FrameEvent): Promise<HTMLImageElement | null> => {
    const key = frame.frame_ref || `inline-${frame.timestamp}`;
    if (imageCache.has(key)) return imageCache.get(key)!;

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { imageCache.set(key, img); resolve(img); };
      img.onerror = () => resolve(null);

      if (frame.data) {
        // Inline base64
        const mime = frame.format === "png" ? "image/png" : "image/jpeg";
        img.src = `data:${mime};base64,${frame.data}`;
      } else if (frame.frame_ref) {
        // Fetch from API
        api.getFrame(sessionId, frame.frame_ref).then((blob) => {
          img.src = URL.createObjectURL(blob);
        }).catch(() => resolve(null));
      } else {
        resolve(null);
      }
    });
  }, [sessionId, imageCache]);

  const getFrameAtTime = useCallback((time: number): FrameEvent | null => {
    const absTime = startTime + time;
    let best: FrameEvent | null = null;
    for (const f of frames) {
      if (f.timestamp <= absTime) best = f;
      else break;
    }
    return best;
  }, [frames, startTime]);

  // Draw frame + touch overlays
  const drawFrame = useCallback(async (time: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const frame = getFrameAtTime(time);
    if (!frame) return;

    const img = await loadFrame(frame);
    if (!img) return;

    if (frame.type === "screen_snapshot") {
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
      }
      ctx.drawImage(img, 0, 0, frame.width, frame.height);
    } else {
      ctx.drawImage(img, frame.x, frame.y, frame.width, frame.height);
    }

    // Touch indicators
    const absTime = startTime + time;
    const window = 400;
    touches
      .filter((t) => t.timestamp >= absTime - window && t.timestamp <= absTime + 50)
      .forEach((touch) => {
        const age = Math.abs(absTime - touch.timestamp) / window;
        const r = 14 + (1 - age) * 10;
        const a = Math.max(0.1, 1 - age);
        ctx.beginPath();
        ctx.arc(touch.x, touch.y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(239, 68, 68, ${a * 0.35})`;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(touch.x, touch.y, r * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(239, 68, 68, ${a * 0.9})`;
        ctx.fill();
      });
  }, [getFrameAtTime, loadFrame, touches, startTime]);

  // Playback loop
  useEffect(() => {
    if (!playing) return;
    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      setCurrentTime((prev) => {
        const next = prev + delta * SPEEDS[speedIdx];
        if (next >= duration) { setPlaying(false); return duration; }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, speedIdx, duration]);

  useEffect(() => { drawFrame(currentTime); }, [currentTime, drawFrame]);

  // Preload nearby frames
  useEffect(() => {
    const absTime = startTime + currentTime;
    frames.filter((f) => f.timestamp >= absTime && f.timestamp <= absTime + 5000).forEach(loadFrame);
  }, [currentTime, frames, startTime, loadFrame]);

  const screenW = (metadata.screenWidth as number) || 390;
  const screenH = (metadata.screenHeight as number) || 844;
  const deviceModel = (metadata.deviceModel as string) || "Mobile";
  const os = (metadata.platform as string) || "unknown";
  const deviceMeta = metadata.device as Record<string, unknown> | undefined;
  const displayDevice = deviceMeta?.deviceModel as string || deviceModel;
  const displayOS = `${deviceMeta?.platform || os} ${deviceMeta?.osVersion || ""}`.trim();

  // Current screen name
  const currentScreen = useMemo(() => {
    const absTime = startTime + currentTime;
    let screen = "";
    for (const n of navs) {
      if (n.timestamp <= absTime) screen = n.screenName;
    }
    return screen;
  }, [currentTime, navs, startTime]);

  return (
    <div className="flex gap-4 w-full" style={{ minHeight: 500 }}>
      {/* Left: Player */}
      <div className="flex flex-col items-center gap-3 flex-1">
        {/* Device bar */}
        <div className="flex items-center gap-3 w-full">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
            <span className="text-[12px] font-medium" style={{ color: "var(--t-text)" }}>
              {displayDevice}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-faint)" }}>
              {displayOS}
            </span>
          </div>
          {currentScreen && (
            <span className="text-[10px] px-2 py-0.5 rounded ml-auto" style={{ backgroundColor: "rgba(34,197,94,0.1)", color: "#22c55e" }}>
              {currentScreen}
            </span>
          )}
        </div>

        {/* Phone frame */}
        <div
          className="relative rounded-[2rem] p-2.5 shadow-2xl mx-auto"
          style={{ backgroundColor: "#1a1a2e", maxWidth: 300, width: "100%" }}
        >
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-20 h-5 rounded-b-xl z-10" style={{ backgroundColor: "#1a1a2e" }} />
          <div
            className="rounded-[1.5rem] overflow-hidden relative"
            style={{ backgroundColor: "#000", aspectRatio: `${screenW} / ${screenH}` }}
          >
            <canvas ref={canvasRef} className="w-full h-full" style={{ objectFit: "contain", imageRendering: "auto" }} />
            {frames.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center flex-col gap-2">
                <Smartphone className="w-8 h-8" style={{ color: "var(--t-text-faint)" }} />
                <p className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>
                  {events.length > 0 ? "No screen frames in this session" : "No data recorded"}
                </p>
                <p className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>
                  {events.length} events captured
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Controls */}
        <div className="w-full max-w-sm space-y-1.5">
          <input
            type="range"
            min={0}
            max={duration || 1}
            value={currentTime}
            onChange={(e) => setCurrentTime(Number(e.target.value))}
            className="w-full h-1 rounded-full appearance-none cursor-pointer"
            style={{ backgroundColor: "var(--t-well-bg)", accentColor: "var(--t-glow)" }}
          />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono" style={{ color: "var(--t-text-faint)" }}>{formatTimeShort(currentTime)}</span>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setCurrentTime(Math.max(0, currentTime - 5000))} className="w-6 h-6 rounded flex items-center justify-center" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}>
                <SkipBack className="w-3 h-3" />
              </button>
              <button onClick={() => setPlaying(!playing)} className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </button>
              <button onClick={() => setCurrentTime(Math.min(duration, currentTime + 5000))} className="w-6 h-6 rounded flex items-center justify-center" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}>
                <SkipForward className="w-3 h-3" />
              </button>
            </div>
            <button onClick={() => setSpeedIdx((speedIdx + 1) % SPEEDS.length)} className="text-[10px] font-mono" style={{ color: "var(--t-text-faint)" }}>
              {SPEEDS[speedIdx]}x · {formatTimeShort(duration)}
            </button>
          </div>
        </div>

        {/* Stats row */}
        <div className="flex gap-3 w-full max-w-sm">
          {[
            { label: "Frames", value: frames.length, color: "var(--t-glow)" },
            { label: "Touches", value: touches.length, color: "#3b82f6" },
            { label: "Screens", value: navs.length, color: "#22c55e" },
            { label: "Errors", value: errors.length, color: "#ef4444" },
            { label: "Network", value: networkEvts.length, color: "#f59e0b" },
          ].map((s) => (
            <div key={s.label} className="flex-1 rounded-lg p-2 text-center" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <p className="text-[14px] font-bold" style={{ color: s.color }}>{s.value}</p>
              <p className="text-[8px] uppercase" style={{ color: "var(--t-text-faint)" }}>{s.label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Activity feed */}
      <div className="w-72 shrink-0 rounded-xl overflow-hidden flex flex-col" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
        <div className="px-3 py-2.5 shrink-0" style={{ borderBottom: "1px solid var(--t-panel-border)" }}>
          <h3 className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
            Activity ({allActivityEvents.length})
          </h3>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {allActivityEvents.map((evt, i) => {
            const isActive = startTime + currentTime >= evt.timestamp;
            return (
              <button
                key={i}
                className="w-full text-left px-2 py-1.5 rounded-lg flex items-start gap-2 transition-colors"
                style={{
                  opacity: isActive ? 1 : 0.4,
                  backgroundColor: isActive ? "var(--t-well-bg)" : "transparent",
                }}
                onClick={() => setCurrentTime(evt.timestamp - startTime)}
              >
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: evt.color }} />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] truncate" style={{ color: evt.color }}>{evt.label}</p>
                  <p className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>
                    {formatTimeAgo(evt.timestamp, startTime)}
                  </p>
                </div>
              </button>
            );
          })}
          {allActivityEvents.length === 0 && (
            <p className="text-[11px] text-center py-6" style={{ color: "var(--t-text-faint)" }}>No events</p>
          )}
        </div>
      </div>
    </div>
  );
}
