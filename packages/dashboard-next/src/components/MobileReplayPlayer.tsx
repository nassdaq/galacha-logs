"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { api } from "@/lib/api";
import {
  Play, Pause, SkipForward, SkipBack,
  AlertTriangle, Globe, Smartphone, Activity,
} from "lucide-react";

interface FrameEvent {
  type: "screen_snapshot" | "screen_diff";
  timestamp: number;
  x: number;
  y: number;
  width: number;
  height: number;
  format: string;
  data?: string;
  frame_ref?: string;
}

interface MobileReplayPlayerProps {
  sessionId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  events: any[];
  metadata: Record<string, unknown>;
}

const SPEEDS = [0.5, 1, 2, 4];

function fmtTime(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

type SidebarTab = "activity" | "network" | "errors";

export function MobileReplayPlayer({ sessionId, events, metadata }: MobileReplayPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [imageCache] = useState<Map<string, HTMLImageElement>>(new Map());
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("activity");
  const rafRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);
  const [canvasReady, setCanvasReady] = useState(false);

  // Parse events
  const parsed = useMemo(() => {
    const frames: FrameEvent[] = [];
    const touches: Array<{ timestamp: number; x: number; y: number; action: string }> = [];
    const errs: Array<{ timestamp: number; message: string; source?: string }> = [];
    const navs: Array<{ timestamp: number; screenName: string }> = [];
    const nets: Array<{ timestamp: number; method: string; url: string; status: number; duration: number }> = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const activity: Array<{ timestamp: number; type: string; label: string; color: string }> = [];

    events.forEach((e) => {
      const t = e.type as string;
      if (t === "screen_snapshot" || t === "screen_diff") {
        if (e.data || e.frame_ref) frames.push(e);
      } else if (t === "touch") {
        touches.push(e);
        if (e.action === "press") activity.push({ timestamp: e.timestamp, type: "touch", label: `Tap at (${Math.round(e.x)}, ${Math.round(e.y)})`, color: "#3b82f6" });
      } else if (t === "js_error") {
        errs.push(e);
        activity.push({ timestamp: e.timestamp, type: "error", label: e.message, color: "#ef4444" });
      } else if (t === "screen_view") {
        navs.push(e);
        activity.push({ timestamp: e.timestamp, type: "nav", label: `Screen: ${e.screenName}`, color: "#22c55e" });
      } else if (t === "network_request") {
        nets.push(e);
        activity.push({ timestamp: e.timestamp, type: "network", label: `${e.method} ${(e.url || "").replace(/https?:\/\/[^/]+/, "")}`, color: "#f59e0b" });
      } else if (t === "custom") {
        activity.push({ timestamp: e.timestamp, type: "custom", label: e.name, color: "#a855f7" });
      } else if (t === "identify") {
        activity.push({ timestamp: e.timestamp, type: "identify", label: `User: ${e.userId}`, color: "#14b8a6" });
      } else if (t === "app_state_change") {
        activity.push({ timestamp: e.timestamp, type: "lifecycle", label: `App → ${e.state}`, color: "#6b7280" });
      } else if (t === "app_launch") {
        activity.push({ timestamp: e.timestamp, type: "launch", label: "App launched", color: "#8b5cf6" });
      }
    });

    frames.sort((a, b) => a.timestamp - b.timestamp);
    activity.sort((a, b) => a.timestamp - b.timestamp);

    const allTs = [...frames.map(f => f.timestamp), ...activity.map(a => a.timestamp)];
    const start = allTs.length > 0 ? Math.min(...allTs) : 0;
    const end = allTs.length > 0 ? Math.max(...allTs) : 0;

    return { frames, touches, errs, navs, nets, activity, startTime: start, duration: end - start };
  }, [events]);

  const { frames, touches, errs, navs, nets, activity, startTime, duration } = parsed;

  // Load frame image
  const loadFrame = useCallback(async (frame: FrameEvent): Promise<HTMLImageElement | null> => {
    const key = frame.frame_ref || `f-${frame.timestamp}`;
    if (imageCache.has(key)) return imageCache.get(key)!;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { imageCache.set(key, img); resolve(img); };
      img.onerror = () => resolve(null);
      if (frame.data) {
        img.src = `data:image/${frame.format === "png" ? "png" : "jpeg"};base64,${frame.data}`;
      } else if (frame.frame_ref) {
        api.getFrame(sessionId, frame.frame_ref).then(b => { img.src = URL.createObjectURL(b); }).catch(() => resolve(null));
      } else { resolve(null); }
    });
  }, [sessionId, imageCache]);

  const getFrameAt = useCallback((time: number): FrameEvent | null => {
    const abs = startTime + time;
    let best: FrameEvent | null = null;
    for (const f of frames) { if (f.timestamp <= abs) best = f; else break; }
    return best;
  }, [frames, startTime]);

  // Draw frame + touch ripples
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
        setCanvasReady(true);
      }
      ctx.drawImage(img, 0, 0, frame.width, frame.height);
    } else {
      ctx.drawImage(img, frame.x, frame.y, frame.width, frame.height);
    }

    // Touch ripples — big, visible, with ring effect like LogRocket
    const abs = startTime + time;
    const touchDuration = 600;
    for (const touch of touches) {
      const dt = abs - touch.timestamp;
      if (dt < 0 || dt > touchDuration) continue;
      const progress = dt / touchDuration;
      const alpha = 1 - progress;

      // Outer expanding ring
      const outerR = 20 + progress * 30;
      ctx.beginPath();
      ctx.arc(touch.x, touch.y, outerR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(239, 68, 68, ${alpha * 0.6})`;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Inner filled circle
      const innerR = 12 * (1 - progress * 0.3);
      ctx.beginPath();
      ctx.arc(touch.x, touch.y, innerR, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha * 0.5})`;
      ctx.fill();

      // Center dot
      ctx.beginPath();
      ctx.arc(touch.x, touch.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.9})`;
      ctx.fill();
    }
  }, [getFrameAt, loadFrame, touches, startTime]);

  // Playback
  useEffect(() => {
    if (!playing) return;
    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      setCurrentTime(prev => {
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

  // Preload
  useEffect(() => {
    const abs = startTime + currentTime;
    frames.filter(f => f.timestamp >= abs && f.timestamp <= abs + 5000).forEach(loadFrame);
  }, [currentTime, frames, startTime, loadFrame]);

  // Current screen
  const currentScreen = useMemo(() => {
    const abs = startTime + currentTime;
    let s = "";
    for (const n of navs) { if (n.timestamp <= abs) s = n.screenName; }
    return s;
  }, [currentTime, navs, startTime]);

  // Sidebar content
  const sidebarItems = useMemo(() => {
    if (sidebarTab === "network") return nets.map(n => ({ timestamp: n.timestamp, label: `${n.method} ${(n.url || "").replace(/https?:\/\/[^/]+/, "")}`, detail: `${n.status} · ${n.duration}ms`, color: n.status >= 400 ? "#ef4444" : "#22c55e" }));
    if (sidebarTab === "errors") return errs.map(e => ({ timestamp: e.timestamp, label: e.message, detail: e.source || "", color: "#ef4444" }));
    return activity.map(a => ({ timestamp: a.timestamp, label: a.label, detail: "", color: a.color }));
  }, [sidebarTab, activity, nets, errs]);

  return (
    <div className="flex gap-3 w-full" style={{ height: "calc(100vh - 160px)", minHeight: 500 }}>
      {/* Main player area — full width like web */}
      <div className="flex-1 flex flex-col min-w-0 rounded-xl overflow-hidden" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
        {/* Top bar */}
        <div className="flex items-center justify-between px-4 py-2 shrink-0" style={{ borderBottom: "1px solid var(--t-panel-border)" }}>
          <div className="flex items-center gap-2">
            {currentScreen && (
              <span className="text-[11px] px-2 py-0.5 rounded font-medium" style={{ backgroundColor: "rgba(34,197,94,0.1)", color: "#22c55e" }}>
                {currentScreen}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-[10px]" style={{ color: "var(--t-text-faint)" }}>
            <span>{frames.length} frames</span>
            <span>{touches.length} touches</span>
            {errs.length > 0 && <span style={{ color: "#ef4444" }}>{errs.length} errors</span>}
          </div>
        </div>

        {/* Replay viewport — takes all available space */}
        <div ref={containerRef} className="flex-1 flex items-center justify-center overflow-hidden" style={{ backgroundColor: "#0a0a0f" }}>
          {frames.length > 0 ? (
            <canvas
              ref={canvasRef}
              style={{
                maxWidth: "100%",
                maxHeight: "100%",
                objectFit: "contain",
                display: canvasReady ? "block" : "none",
              }}
            />
          ) : (
            <div className="text-center">
              <Smartphone className="w-10 h-10 mx-auto mb-3" style={{ color: "var(--t-text-faint)" }} />
              <p className="text-[13px]" style={{ color: "var(--t-text-muted)" }}>
                {events.length > 0 ? "No screen frames in this session" : "No data recorded"}
              </p>
              <p className="text-[11px] mt-1" style={{ color: "var(--t-text-faint)" }}>
                {events.length} events captured
              </p>
            </div>
          )}
        </div>

        {/* Timeline + controls at bottom */}
        <div className="px-4 py-3 shrink-0" style={{ borderTop: "1px solid var(--t-panel-border)" }}>
          {/* Timeline with markers */}
          <div className="relative mb-2">
            <input
              type="range" min={0} max={duration || 1} value={currentTime}
              onChange={e => setCurrentTime(Number(e.target.value))}
              className="w-full h-1 rounded-full appearance-none cursor-pointer"
              style={{ backgroundColor: "var(--t-well-bg)", accentColor: "var(--t-glow)" }}
            />
            {/* Error markers */}
            {errs.map((e, i) => {
              const pos = duration > 0 ? ((e.timestamp - startTime) / duration) * 100 : 0;
              return pos >= 0 && pos <= 100 ? (
                <div key={`e${i}`} className="absolute top-0 w-2 h-2 rounded-full -translate-x-1/2 -translate-y-0.5"
                  style={{ left: `${pos}%`, backgroundColor: "#ef4444" }} title={e.message} />
              ) : null;
            })}
            {/* Nav markers */}
            {navs.map((n, i) => {
              const pos = duration > 0 ? ((n.timestamp - startTime) / duration) * 100 : 0;
              return pos >= 0 && pos <= 100 ? (
                <div key={`n${i}`} className="absolute bottom-0 w-2 h-2 rounded-full -translate-x-1/2 translate-y-0.5"
                  style={{ left: `${pos}%`, backgroundColor: "#22c55e" }} title={n.screenName} />
              ) : null;
            })}
          </div>
          {/* Controls */}
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono w-20" style={{ color: "var(--t-text-faint)" }}>
              {fmtTime(currentTime)}
            </span>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setCurrentTime(Math.max(0, currentTime - 5000))}
                className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}>
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => setPlaying(!playing)}
                className="w-9 h-9 rounded-lg flex items-center justify-center"
                style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <button onClick={() => setCurrentTime(Math.min(duration, currentTime + 5000))}
                className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}>
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>
            <button onClick={() => setSpeedIdx((speedIdx + 1) % SPEEDS.length)}
              className="text-[11px] font-mono w-20 text-right" style={{ color: "var(--t-text-faint)" }}>
              {SPEEDS[speedIdx]}x &middot; {fmtTime(duration)}
            </button>
          </div>
        </div>
      </div>

      {/* Sidebar — same as web player */}
      <div className="w-72 shrink-0 flex flex-col rounded-xl overflow-hidden" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
        {/* Tabs */}
        <div className="flex shrink-0" style={{ borderBottom: "1px solid var(--t-panel-border)" }}>
          {([
            { id: "activity" as SidebarTab, label: "Activity", icon: Activity, count: activity.length },
            { id: "network" as SidebarTab, label: "Network", icon: Globe, count: nets.length },
            { id: "errors" as SidebarTab, label: "Errors", icon: AlertTriangle, count: errs.length },
          ]).map(tab => (
            <button key={tab.id} onClick={() => setSidebarTab(tab.id)}
              className="flex-1 flex items-center justify-center gap-1 py-2.5 text-[10px] font-medium uppercase tracking-wider transition-colors"
              style={{
                color: sidebarTab === tab.id ? "var(--t-glow)" : "var(--t-text-faint)",
                borderBottom: sidebarTab === tab.id ? "2px solid var(--t-glow)" : "2px solid transparent",
              }}>
              <tab.icon className="w-3 h-3" />
              {tab.label}
              {tab.count > 0 && (
                <span className="text-[9px] px-1 rounded" style={{
                  backgroundColor: tab.id === "errors" && tab.count > 0 ? "rgba(239,68,68,0.15)" : "var(--t-well-bg)",
                  color: tab.id === "errors" && tab.count > 0 ? "#ef4444" : "var(--t-text-faint)",
                }}>{tab.count}</span>
              )}
            </button>
          ))}
        </div>

        {/* Items */}
        <div className="flex-1 overflow-y-auto p-1.5">
          {sidebarItems.length === 0 && (
            <p className="text-[11px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>
              No {sidebarTab} events
            </p>
          )}
          {sidebarItems.map((item, i) => {
            const isActive = startTime + currentTime >= item.timestamp;
            const isCurrent = i < sidebarItems.length - 1
              ? startTime + currentTime >= item.timestamp && startTime + currentTime < sidebarItems[i + 1].timestamp
              : startTime + currentTime >= item.timestamp;
            return (
              <button key={i} onClick={() => setCurrentTime(item.timestamp - startTime)}
                className="w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2 transition-all"
                style={{
                  opacity: isActive ? 1 : 0.35,
                  backgroundColor: isCurrent ? "var(--t-well-bg)" : "transparent",
                  borderLeft: isCurrent ? `2px solid ${item.color}` : "2px solid transparent",
                }}>
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: item.color }} />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] leading-tight truncate" style={{ color: isActive ? "var(--t-text)" : "var(--t-text-faint)" }}>
                    {item.label}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>
                      {fmtTime(item.timestamp - startTime)}
                    </span>
                    {item.detail && (
                      <span className="text-[9px] truncate" style={{ color: "var(--t-text-faint)" }}>
                        {item.detail}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
