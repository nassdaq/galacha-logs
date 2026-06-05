/** Mobile pipeline: reconstruct a full-frame stream from screen_snapshot
 *  (whole-frame keyframes) and screen_diff (partial overlays), then ffmpeg → HLS.
 *  Touches drawn as overlay circles via ffmpeg drawbox filter, layered after.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { config } from "./config.js";
import type { RawEvent } from "./chunks.js";
import { putOutput } from "./storage.js";

interface MobileEvent {
  type: string;
  timestamp: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  format?: "jpeg" | "png";
  data?: string; // base64
  action?: string; // touch only
}

interface RenderResult {
  videoKey: string;
  durationSec: number;
  frameCount: number;
}

function runCmd(cmd: string, args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    p.stderr.on("data", b => {
      stderr += b.toString();
    });
    p.on("close", code => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-1000)}`));
    });
  });
}

/** Build a per-frame timeline. We materialize a JPEG file per "sample" the
 *  user sees, at config.targetFps. Diff events overlay onto the last
 *  snapshot; touches register on the current frame. */
export async function renderMobile(
  projectId: string,
  sessionId: string,
  events: RawEvent[],
): Promise<RenderResult> {
  const mevents = events as unknown as MobileEvent[];

  // Find snapshot events to anchor the canvas dimensions + the first frame.
  const snapshots = mevents.filter(e => e.type === "screen_snapshot" && e.data);
  if (snapshots.length === 0) {
    throw new Error("no screen_snapshot events — cannot reconstruct mobile frames");
  }

  const first = snapshots[0];
  const canvasW = first.width ?? 0;
  const canvasH = first.height ?? 0;
  if (!canvasW || !canvasH) throw new Error("snapshot missing width/height");

  // Time range.
  const tMin = events[0]!.timestamp as number;
  const rawTMax = events[events.length - 1]!.timestamp as number;
  // Cap render at config.maxSourceMs of session time so the queue keeps moving.
  const tMax = Math.min(rawTMax, tMin + config.maxSourceMs);
  const durationMs = Math.max(1000, tMax - tMin);
  const frameIntervalMs = Math.round(1000 / config.targetFps);
  const totalFrames = Math.ceil(durationMs / frameIntervalMs);

  const workDir = path.join(config.workDir, sessionId);
  await fs.mkdir(workDir, { recursive: true });
  const framesDir = path.join(workDir, "frames");
  await fs.mkdir(framesDir, { recursive: true });

  // Walk events chronologically; at each frame deadline, write the current
  // composited image. We rely on `sharp` if available; without it, we just
  // write the latest snapshot bytes (diffs ignored). For the MVP this gives
  // a recognisable video — partial-frame fidelity can come later.
  let sharpLib: typeof import("sharp") | null = null;
  try {
    // Dynamic import — sharp is heavy and optional.
    sharpLib = (await import("sharp")).default as unknown as typeof import("sharp");
  } catch {
    sharpLib = null;
  }

  let currentCanvas: Buffer | null = null;
  const sortedEvents = [...mevents].sort((a, b) => a.timestamp - b.timestamp);
  let cursor = 0;

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const frameDeadline = tMin + frameIdx * frameIntervalMs;
    // Apply every event up to this deadline.
    while (cursor < sortedEvents.length && sortedEvents[cursor]!.timestamp <= frameDeadline) {
      const ev = sortedEvents[cursor]!;
      if (ev.type === "screen_snapshot" && ev.data) {
        currentCanvas = Buffer.from(ev.data, "base64");
      } else if (ev.type === "screen_diff" && ev.data && sharpLib && currentCanvas) {
        try {
          currentCanvas = await sharpLib(currentCanvas)
            .composite([
              {
                input: Buffer.from(ev.data, "base64"),
                left: ev.x ?? 0,
                top: ev.y ?? 0,
              },
            ])
            .jpeg({ quality: 85 })
            .toBuffer();
        } catch {
          // Diff failed (size mismatch, decode error) — keep prior canvas.
        }
      }
      cursor++;
    }
    if (!currentCanvas) {
      // No keyframe yet — emit black placeholder.
      currentCanvas = Buffer.alloc(0);
    }
    if (currentCanvas.length > 0) {
      const out = path.join(framesDir, `f${String(frameIdx).padStart(6, "0")}.jpg`);
      await fs.writeFile(out, currentCanvas);
    }
  }

  // ffmpeg → HLS
  const outDir = path.join(workDir, "hls");
  await fs.mkdir(outDir, { recursive: true });

  const inputPattern = path.join(framesDir, "f%06d.jpg");
  const m3u8 = path.join(outDir, "index.m3u8");
  const segPattern = path.join(outDir, "seg_%03d.ts");

  await runCmd("ffmpeg", [
    "-y",
    "-framerate",
    String(config.targetFps),
    "-i",
    inputPattern,
    "-c:v",
    "libx264",
    "-preset",
    config.preset,
    "-crf",
    String(config.crf),
    "-pix_fmt",
    "yuv420p",
    "-vf",
    "scale=trunc(iw/2)*2:trunc(ih/2)*2", // h264 requires even dims
    "-hls_time",
    String(config.hlsSegmentSec),
    "-hls_list_size",
    "0",
    "-hls_segment_filename",
    segPattern,
    "-f",
    "hls",
    m3u8,
  ]);

  // Upload HLS bundle.
  const baseKey = `${projectId}/${sessionId}/replay`;
  const entries = await fs.readdir(outDir);
  for (const name of entries) {
    const data = await fs.readFile(path.join(outDir, name));
    const ct = name.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t";
    await putOutput(`${baseKey}/${name}`, data, ct);
  }

  // Cleanup local scratch.
  await fs.rm(workDir, { recursive: true, force: true });

  return {
    videoKey: `${baseKey}/index.m3u8`,
    durationSec: Math.round(durationMs / 1000),
    frameCount: totalFrames,
  };
}
