"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { api } from "@/lib/api";
import {
  Play, Pause, SkipForward, SkipBack,
  AlertTriangle, Globe, Activity, Smartphone,
  Wifi, Clock,
} from "lucide-react";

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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  events: any[];
  metadata: Record<string, unknown>;
  /** When true, renders only the canvas viewport (no controls/sidebar — parent provides those) */
  embedded?: boolean;
}

const SPEEDS = [0.5, 1, 2, 4];
function fmtTime(ms: number) { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function fmtDuration(ms: number) { if (ms < 1000) return `${Math.round(ms)}ms`; return `${(ms / 1000).toFixed(1)}s`; }

type Tab = "events" | "network" | "errors";

export function MobileReplayPlayer({ sessionId, events, metadata, embedded }: MobileReplayPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [imgCache] = useState<Map<string, HTMLImageElement>>(new Map());
  const [tab, setTab] = useState<Tab>("events");
  const [activeTouches, setActiveTouches] = useState<Array<{ id: number; x: number; y: number; startTime: number }>>([]);
  const rafRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);
  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number } | null>(null);

  const parsed = useMemo(() => {
    const frames: FrameEvent[] = [];
    const touches: Array<{ timestamp: number; x: number; y: number; action: string }> = [];
    const errs: Array<{ timestamp: number; message: string; source?: string; stack?: string }> = [];
    const navs: Array<{ timestamp: number; screenName: string }> = [];
    const nets: Array<{ timestamp: number; method: string; url: string; status: number; duration: number }> = [];
    const activity: Array<{ timestamp: number; label: string; color: string; type: string }> = [];

    events.forEach((e) => {
      const t = e.type as string;
      if (t === "screen_snapshot" || t === "screen_diff") { if (e.data || e.frame_ref) frames.push(e); }
      else if (t === "touch") { touches.push(e); if (e.action === "press") activity.push({ timestamp: e.timestamp, label: `Tap (${Math.round(e.x)}, ${Math.round(e.y)})`, color: "#3b82f6", type: "touch" }); }
      else if (t === "js_error") { errs.push(e); activity.push({ timestamp: e.timestamp, label: e.message, color: "#ef4444", type: "error" }); }
      else if (t === "screen_view") { navs.push(e); activity.push({ timestamp: e.timestamp, label: e.screenName, color: "#22c55e", type: "screen" }); }
      else if (t === "network_request") { nets.push(e); activity.push({ timestamp: e.timestamp, label: `${e.method} ${(e.url || "").replace(/https?:\/\/[^/]+/, "")}`, color: e.status >= 400 ? "#ef4444" : "#f59e0b", type: "network" }); }
      else if (t === "custom") { activity.push({ timestamp: e.timestamp, label: e.name, color: "#a855f7", type: "custom" }); }
      else if (t === "identify") { activity.push({ timestamp: e.timestamp, label: `${e.userId}`, color: "#14b8a6", type: "user" }); }
      else if (t === "app_state_change") { activity.push({ timestamp: e.timestamp, label: `App → ${e.state}`, color: "#6b7280", type: "lifecycle" }); }
      else if (t === "app_launch") { activity.push({ timestamp: e.timestamp, label: "App launched", color: "#8b5cf6", type: "launch" }); }
    });

    frames.sort((a, b) => a.timestamp - b.timestamp);
    activity.sort((a, b) => a.timestamp - b.timestamp);
    const allTs = [...frames.map(f => f.timestamp), ...activity.map(a => a.timestamp)];
    const start = allTs.length > 0 ? Math.min(...allTs) : 0;
    const end = allTs.length > 0 ? Math.max(...allTs) : 0;
    return { frames, touches, errs, navs, nets, activity, startTime: start, duration: end - start };
  }, [events]);

  const { frames, touches, errs, navs, nets, activity, startTime, duration } = parsed;

  const loadFrame = useCallback(async (frame: FrameEvent): Promise<HTMLImageElement | null> => {
    const key = frame.frame_ref || `f-${frame.timestamp}`;
    if (imgCache.has(key)) return imgCache.get(key)!;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { imgCache.set(key, img); resolve(img); };
      img.onerror = () => resolve(null);
      if (frame.data) img.src = `data:image/${frame.format === "png" ? "png" : "jpeg"};base64,${frame.data}`;
      else if (frame.frame_ref) api.getFrame(sessionId, frame.frame_ref).then(b => { img.src = URL.createObjectURL(b); }).catch(() => resolve(null));
      else resolve(null);
    });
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

  // Touch overlays
  useEffect(() => {
    const abs = startTime + currentTime;
    const dur = 700;
    setActiveTouches(
      touches.filter(t => t.action === "press" && abs >= t.timestamp && abs - t.timestamp < dur)
        .map(t => ({ id: t.timestamp, x: t.x, y: t.y, startTime: t.timestamp }))
    );
  }, [currentTime, touches, startTime]);

  // Playback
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

  useEffect(() => { drawFrame(currentTime); }, [currentTime, drawFrame]);
  useEffect(() => { const a = startTime + currentTime; frames.filter(f => f.timestamp >= a && f.timestamp <= a + 5000).forEach(loadFrame); }, [currentTime, frames, startTime, loadFrame]);

  const currentScreen = useMemo(() => {
    const abs = startTime + currentTime;
    let s = "";
    for (const n of navs) { if (n.timestamp <= abs) s = n.screenName; }
    return s;
  }, [currentTime, navs, startTime]);

  const deviceMeta = metadata.device as Record<string, unknown> | undefined;
  const screenW = (deviceMeta?.screenWidth as number) || (metadata.screenWidth as number) || 390;
  const screenH = (deviceMeta?.screenHeight as number) || (metadata.screenHeight as number) || 844;

  const sidebarItems = useMemo(() => {
    if (tab === "network") return nets.map(n => ({ ts: n.timestamp, label: `${n.method} ${(n.url || "").replace(/https?:\/\/[^/]+/, "") || "/"}`, sub: `${n.status} · ${fmtDuration(n.duration)}`, color: n.status >= 400 ? "#ef4444" : n.status >= 300 ? "#f59e0b" : "#22c55e", badge: String(n.status) }));
    if (tab === "errors") return errs.map(e => ({ ts: e.timestamp, label: e.message, sub: e.source || "", color: "#ef4444", badge: "" }));
    return activity.map(a => ({ ts: a.timestamp, label: a.label, sub: "", color: a.color, badge: "" }));
  }, [tab, activity, nets, errs]);

  // Embedded mode: just the canvas viewport, no surrounding UI
  if (embedded) {
    return (
      <div className="absolute inset-0 flex items-center justify-center" style={{ backgroundColor: "#0c0c14" }}>
        {frames.length > 0 ? (
          <div className="relative overflow-hidden rounded-lg" style={{ maxHeight: "100%", maxWidth: 380, aspectRatio: `${screenW} / ${screenH}` }}>
            <canvas ref={canvasRef} className="w-full h-full" style={{ objectFit: "contain", display: "block" }} />
            {canvasDims && activeTouches.map((touch) => {
              const age = (startTime + currentTime - touch.startTime) / 500;
              const canvas = canvasRef.current;
              if (!canvas || age > 1) return null;
              const sx = canvas.clientWidth / canvasDims.w;
              const sy = canvas.clientHeight / canvasDims.h;
              const px = touch.x * sx;
              const py = touch.y * sy;
              const rippleScale = 1 + age * 1.2;
              const opacity = Math.max(0, 1 - age);
              return (
                <div key={touch.id} className="pointer-events-none absolute" style={{ left: px, top: py, transform: "translate(-50%, -50%)", zIndex: 3 }}>
                  <div style={{ width: 24, height: 24, borderRadius: "50%", border: `1.5px solid rgba(59,130,246,${opacity * 0.5})`, transform: `scale(${rippleScale})`, position: "absolute", top: -12, left: -12 }} />
                  <div style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: `rgba(59,130,246,${opacity * 0.7})`, position: "absolute", top: -4, left: -4 }} />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center">
            <Smartphone className="w-10 h-10 mx-auto mb-3" style={{ color: "var(--t-text-faint)" }} />
            <p className="text-[13px]" style={{ color: "var(--t-text-muted)" }}>{events.length > 0 ? "No screen frames" : "No data"}</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex gap-3 w-full" style={{ height: "calc(100vh - 160px)", minHeight: 500 }}>
      {/* Player area */}
      <div className="flex-1 flex flex-col min-w-0 rounded-xl overflow-hidden" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
        {/* Top bar with screen info */}
        <div className="flex items-center justify-between px-4 py-2 shrink-0" style={{ borderBottom: "1px solid var(--t-panel-border)" }}>
          <div className="flex items-center gap-2">
            <Smartphone className="w-3.5 h-3.5" style={{ color: "var(--t-glow)" }} />
            <span className="text-[11px] font-medium" style={{ color: "var(--t-text-muted)" }}>
              {String(deviceMeta?.deviceModel || metadata.deviceModel || "Mobile")}
              {deviceMeta?.osVersion ? ` · ${deviceMeta.platform} ${deviceMeta.osVersion}` : ""}
            </span>
            {currentScreen && <span className="text-[10px] px-2 py-0.5 rounded font-medium" style={{ backgroundColor: "rgba(34,197,94,0.1)", color: "#22c55e" }}>{currentScreen}</span>}
          </div>
          <div className="flex items-center gap-2 text-[10px]" style={{ color: "var(--t-text-faint)" }}>
            <span>{frames.length} frames</span>
            <span>·</span>
            <span>{touches.filter(t => t.action === "press").length} taps</span>
            {errs.length > 0 && <><span>·</span><span style={{ color: "#ef4444" }}>{errs.length} errors</span></>}
          </div>
        </div>

        {/* Viewport */}
        <div className="flex-1 flex items-center justify-center overflow-hidden p-4" style={{ backgroundColor: "#0c0c14" }}>
          {frames.length > 0 ? (
            <div className="relative overflow-hidden rounded-lg" style={{ aspectRatio: `${screenW} / ${screenH}`, maxHeight: "100%", maxWidth: 380 }}>
              <canvas ref={canvasRef} className="w-full h-full" style={{ objectFit: "contain", display: "block" }} />
              {/* Touch ripples */}
              {canvasDims && activeTouches.map((touch) => {
                const age = (startTime + currentTime - touch.startTime) / 500;
                const canvas = canvasRef.current;
                if (!canvas || age > 1) return null;
                const sx = canvas.clientWidth / canvasDims.w;
                const sy = canvas.clientHeight / canvasDims.h;
                const px = touch.x * sx;
                const py = touch.y * sy;
                const rippleScale = 1 + age * 1.2;
                const opacity = Math.max(0, 1 - age);
                return (
                  <div key={touch.id} className="pointer-events-none absolute" style={{ left: px, top: py, transform: "translate(-50%, -50%)", zIndex: 3 }}>
                    {/* Small expanding ring */}
                    <div style={{ width: 24, height: 24, borderRadius: "50%", border: `1.5px solid rgba(59,130,246,${opacity * 0.5})`, transform: `scale(${rippleScale})`, position: "absolute", top: -12, left: -12 }} />
                    {/* Dot */}
                    <div style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: `rgba(59,130,246,${opacity * 0.7})`, position: "absolute", top: -4, left: -4 }} />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center">
              <Smartphone className="w-10 h-10 mx-auto mb-3" style={{ color: "var(--t-text-faint)" }} />
              <p className="text-[13px]" style={{ color: "var(--t-text-muted)" }}>{events.length > 0 ? "No screen frames recorded" : "No data"}</p>
              <p className="text-[11px] mt-1" style={{ color: "var(--t-text-faint)" }}>{events.length} events captured</p>
            </div>
          )}
        </div>

        {/* Timeline + controls */}
        <div className="px-4 py-3 shrink-0" style={{ borderTop: "1px solid var(--t-panel-border)" }}>
          <div className="relative mb-2">
            <input type="range" min={0} max={duration || 1} value={currentTime} onChange={e => setCurrentTime(Number(e.target.value))}
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer" style={{ backgroundColor: "var(--t-well-bg)", accentColor: "var(--t-glow)" }} />
            {errs.map((e, i) => { const p = duration > 0 ? ((e.timestamp - startTime) / duration) * 100 : 0; return p >= 0 && p <= 100 ? <div key={`e${i}`} className="absolute top-0 w-2 h-2 rounded-full -translate-x-1/2 -translate-y-1" style={{ left: `${p}%`, backgroundColor: "#ef4444" }} title={e.message} /> : null; })}
            {navs.map((n, i) => { const p = duration > 0 ? ((n.timestamp - startTime) / duration) * 100 : 0; return p >= 0 && p <= 100 ? <div key={`n${i}`} className="absolute bottom-0 w-2 h-2 rounded-full -translate-x-1/2 translate-y-1" style={{ left: `${p}%`, backgroundColor: "#22c55e" }} title={n.screenName} /> : null; })}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono w-20" style={{ color: "var(--t-text-faint)" }}>{fmtTime(currentTime)}</span>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setCurrentTime(Math.max(0, currentTime - 5000))} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}><SkipBack className="w-3.5 h-3.5" /></button>
              <button onClick={() => setPlaying(!playing)} className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>{playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}</button>
              <button onClick={() => setCurrentTime(Math.min(duration, currentTime + 5000))} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}><SkipForward className="w-3.5 h-3.5" /></button>
            </div>
            <button onClick={() => setSpeedIdx((speedIdx + 1) % SPEEDS.length)} className="text-[11px] font-mono w-20 text-right" style={{ color: "var(--t-text-faint)" }}>{SPEEDS[speedIdx]}x · {fmtTime(duration)}</button>
          </div>
        </div>
      </div>

      {/* Sidebar */}
      <div className="w-80 shrink-0 flex flex-col rounded-xl overflow-hidden" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
        {/* Tabs */}
        <div className="flex shrink-0" style={{ borderBottom: "1px solid var(--t-panel-border)" }}>
          {([
            { id: "events" as Tab, label: "Events", icon: Activity, count: activity.length },
            { id: "network" as Tab, label: "Network", icon: Wifi, count: nets.length },
            { id: "errors" as Tab, label: "Errors", icon: AlertTriangle, count: errs.length },
          ]).map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[10px] font-medium uppercase tracking-wider transition-colors"
              style={{ color: tab === t.id ? "var(--t-glow)" : "var(--t-text-faint)", borderBottom: tab === t.id ? "2px solid var(--t-glow)" : "2px solid transparent" }}>
              <t.icon className="w-3 h-3" />
              {t.label}
              {t.count > 0 && <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: t.id === "errors" && t.count > 0 ? "rgba(239,68,68,0.15)" : "var(--t-well-bg)", color: t.id === "errors" && t.count > 0 ? "#ef4444" : "var(--t-text-faint)" }}>{t.count}</span>}
            </button>
          ))}
        </div>

        {/* Network summary when on network tab */}
        {tab === "network" && nets.length > 0 && (
          <div className="flex gap-2 px-3 py-2 shrink-0" style={{ borderBottom: "1px solid var(--t-panel-border)" }}>
            <div className="flex-1 rounded-lg p-2 text-center" style={{ backgroundColor: "var(--t-well-bg)" }}>
              <p className="text-[13px] font-bold" style={{ color: "#22c55e" }}>{nets.filter(n => n.status < 400).length}</p>
              <p className="text-[8px] uppercase" style={{ color: "var(--t-text-faint)" }}>Success</p>
            </div>
            <div className="flex-1 rounded-lg p-2 text-center" style={{ backgroundColor: "var(--t-well-bg)" }}>
              <p className="text-[13px] font-bold" style={{ color: "#ef4444" }}>{nets.filter(n => n.status >= 400).length}</p>
              <p className="text-[8px] uppercase" style={{ color: "var(--t-text-faint)" }}>Failed</p>
            </div>
            <div className="flex-1 rounded-lg p-2 text-center" style={{ backgroundColor: "var(--t-well-bg)" }}>
              <p className="text-[13px] font-bold" style={{ color: "var(--t-text)" }}>{fmtDuration(nets.reduce((s, n) => s + n.duration, 0) / nets.length)}</p>
              <p className="text-[8px] uppercase" style={{ color: "var(--t-text-faint)" }}>Avg time</p>
            </div>
          </div>
        )}

        {/* Items */}
        <div className="flex-1 overflow-y-auto p-1.5">
          {sidebarItems.length === 0 && <p className="text-[11px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>No {tab}</p>}
          {sidebarItems.map((item, i) => {
            const isActive = startTime + currentTime >= item.ts;
            const isCurrent = i < sidebarItems.length - 1 ? isActive && startTime + currentTime < sidebarItems[i + 1].ts : isActive;
            return (
              <button key={i} onClick={() => setCurrentTime(item.ts - startTime)}
                className="w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2 transition-all group"
                style={{ opacity: isActive ? 1 : 0.35, backgroundColor: isCurrent ? "var(--t-well-bg)" : "transparent", borderLeft: isCurrent ? `2px solid ${item.color}` : "2px solid transparent" }}>
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: item.color }} />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] leading-tight truncate" style={{ color: isActive ? "var(--t-text)" : "var(--t-text-faint)" }}>{item.label}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{fmtTime(item.ts - startTime)}</span>
                    {item.sub && <span className="text-[9px] truncate" style={{ color: "var(--t-text-faint)" }}>{item.sub}</span>}
                    {item.badge && <span className="text-[9px] px-1 rounded" style={{ backgroundColor: item.color + "20", color: item.color }}>{item.badge}</span>}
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
