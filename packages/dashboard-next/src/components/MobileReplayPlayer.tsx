"use client";

import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { api } from "@/lib/api";
import { Play, Pause, SkipForward, SkipBack, Smartphone } from "lucide-react";

interface FrameEvent {
  type: "screen_snapshot" | "screen_diff";
  timestamp: number;
  x: number;
  y: number;
  width: number;
  height: number;
  format: string;
  frame_ref: string;
}

interface TouchEvent {
  timestamp: number;
  x: number;
  y: number;
  action: string;
}

interface MobileReplayPlayerProps {
  sessionId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  events: any[];
  metadata: Record<string, unknown>;
}

const SPEEDS = [0.5, 1, 2, 4];

export function MobileReplayPlayer({ sessionId, events, metadata }: MobileReplayPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [frameCache] = useState<Map<string, HTMLImageElement>>(new Map());
  const rafRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);

  // Separate frame and touch events
  const { frames, touches, startTime, endTime, duration } = useMemo(() => {
    const f: FrameEvent[] = [];
    const t: TouchEvent[] = [];

    events.forEach((e) => {
      const type = e.type;
      if (type === "screen_snapshot" || type === "screen_diff") {
        if (e.frame_ref) f.push(e as FrameEvent);
      } else if (type === "touch") {
        t.push({ timestamp: e.timestamp, x: e.x, y: e.y, action: e.action });
      }
    });

    f.sort((a, b) => a.timestamp - b.timestamp);
    t.sort((a, b) => a.timestamp - b.timestamp);

    const start = f.length > 0 ? f[0].timestamp : 0;
    const end = f.length > 0 ? f[f.length - 1].timestamp : 0;

    return { frames: f, touches: t, startTime: start, endTime: end, duration: end - start };
  }, [events]);

  // Preload a frame image
  const loadFrame = useCallback(async (frameRef: string): Promise<HTMLImageElement | null> => {
    if (frameCache.has(frameRef)) return frameCache.get(frameRef)!;

    try {
      const blob = await api.getFrame(sessionId, frameRef);
      const url = URL.createObjectURL(blob);
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          frameCache.set(frameRef, img);
          resolve(img);
        };
        img.onerror = () => resolve(null);
        img.src = url;
      });
    } catch {
      return null;
    }
  }, [sessionId, frameCache]);

  // Find the frame at or before a given time
  const getFrameAtTime = useCallback((time: number): FrameEvent | null => {
    const absTime = startTime + time;
    let best: FrameEvent | null = null;
    for (const f of frames) {
      if (f.timestamp <= absTime) best = f;
      else break;
    }
    return best;
  }, [frames, startTime]);

  // Draw current frame + touch overlays
  const drawFrame = useCallback(async (time: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const frame = getFrameAtTime(time);
    if (!frame) return;

    const img = await loadFrame(frame.frame_ref);
    if (!img) return;

    // Set canvas size from first full snapshot
    if (frame.type === "screen_snapshot") {
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
      }
      ctx.drawImage(img, 0, 0, frame.width, frame.height);
    } else {
      // Diff: draw at offset
      ctx.drawImage(img, frame.x, frame.y, frame.width, frame.height);
    }

    // Draw touch indicators
    const absTime = startTime + time;
    const touchWindow = 300; // show touches within 300ms
    const activeTouches = touches.filter(
      (t) => t.timestamp >= absTime - touchWindow && t.timestamp <= absTime + 50
    );

    for (const touch of activeTouches) {
      const age = Math.abs(absTime - touch.timestamp) / touchWindow;
      const radius = 12 + (1 - age) * 8;
      const alpha = Math.max(0.1, 1 - age);

      ctx.beginPath();
      ctx.arc(touch.x, touch.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha * 0.4})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(touch.x, touch.y, radius * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha * 0.8})`;
      ctx.fill();
    }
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
        if (next >= duration) {
          setPlaying(false);
          return duration;
        }
        return next;
      });

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, speedIdx, duration]);

  // Draw whenever currentTime changes
  useEffect(() => {
    drawFrame(currentTime);
  }, [currentTime, drawFrame]);

  // Preload nearby frames
  useEffect(() => {
    const absTime = startTime + currentTime;
    const window = 5000; // 5 second preload window
    const nearby = frames.filter(
      (f) => f.timestamp >= absTime && f.timestamp <= absTime + window
    );
    nearby.forEach((f) => loadFrame(f.frame_ref));
  }, [currentTime, frames, startTime, loadFrame]);

  const formatTime = (ms: number) => {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  };

  const screenW = (metadata.screenWidth as number) || 390;
  const screenH = (metadata.screenHeight as number) || 844;
  const deviceModel = (metadata.deviceModel as string) || "Mobile";
  const os = (metadata.platform as string) || "unknown";

  // Error markers on timeline
  const errorEvents = events.filter((e) => e.type === "js_error");
  const navEvents = events.filter((e) => e.type === "screen_view");

  return (
    <div className="flex flex-col items-center gap-4 w-full">
      {/* Device info */}
      <div className="flex items-center gap-2">
        <Smartphone className="w-3.5 h-3.5" style={{ color: "var(--t-glow)" }} />
        <span className="text-[11px]" style={{ color: "var(--t-text-muted)" }}>
          {deviceModel} · {os} · {screenW}x{screenH}
        </span>
      </div>

      {/* Phone frame */}
      <div
        className="relative rounded-[2.5rem] p-3 shadow-2xl"
        style={{
          backgroundColor: "var(--t-panel-border)",
          maxWidth: 320,
          width: "100%",
        }}
      >
        {/* Notch */}
        <div
          className="absolute top-0 left-1/2 -translate-x-1/2 w-24 h-6 rounded-b-2xl z-10"
          style={{ backgroundColor: "var(--t-panel-border)" }}
        />
        {/* Screen */}
        <div
          className="rounded-[2rem] overflow-hidden relative"
          style={{
            backgroundColor: "#000",
            aspectRatio: `${screenW} / ${screenH}`,
          }}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full"
            style={{ objectFit: "contain" }}
          />
          {frames.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center">
              <p className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>
                No screen frames recorded
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="w-full max-w-md space-y-2">
        {/* Timeline */}
        <div className="relative w-full h-6">
          <input
            type="range"
            min={0}
            max={duration || 1}
            value={currentTime}
            onChange={(e) => setCurrentTime(Number(e.target.value))}
            className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
            style={{ backgroundColor: "var(--t-well-bg)", accentColor: "var(--t-glow)" }}
          />
          {/* Error markers */}
          {errorEvents.map((e, i) => {
            const pos = duration > 0 ? ((e.timestamp - startTime) / duration) * 100 : 0;
            if (pos < 0 || pos > 100) return null;
            return (
              <div
                key={`err-${i}`}
                className="absolute top-0 w-1.5 h-1.5 rounded-full"
                style={{ left: `${pos}%`, backgroundColor: "#ef4444", transform: "translateX(-50%)" }}
                title={e.message}
              />
            );
          })}
          {/* Nav markers */}
          {navEvents.map((e, i) => {
            const pos = duration > 0 ? ((e.timestamp - startTime) / duration) * 100 : 0;
            if (pos < 0 || pos > 100) return null;
            return (
              <div
                key={`nav-${i}`}
                className="absolute bottom-0 w-1.5 h-1.5 rounded-full"
                style={{ left: `${pos}%`, backgroundColor: "#22c55e", transform: "translateX(-50%)" }}
                title={e.screenName}
              />
            );
          })}
        </div>

        {/* Buttons */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono w-16" style={{ color: "var(--t-text-faint)" }}>
            {formatTime(currentTime)}
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentTime(Math.max(0, currentTime - 5000))}
              className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors"
              style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setPlaying(!playing)}
              className="w-9 h-9 rounded-lg flex items-center justify-center transition-colors"
              style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              onClick={() => setCurrentTime(Math.min(duration, currentTime + 5000))}
              className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors"
              style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => setSpeedIdx((speedIdx + 1) % SPEEDS.length)}
            className="text-[10px] font-mono w-16 text-right transition-colors"
            style={{ color: "var(--t-text-faint)" }}
          >
            {SPEEDS[speedIdx]}x · {formatTime(duration)}
          </button>
        </div>
      </div>
    </div>
  );
}
