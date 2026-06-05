/** Web pipeline:
 *  1. Load rrweb-player in a Chromium page at the recorded viewport.
 *  2. Drive CDP Page.startScreencast to receive base64 JPEG frames.
 *  3. Write frames at config.targetFps to disk.
 *  4. ffmpeg → HLS, upload.
 *
 *  We render at config.webReplaySpeed× faster than realtime; ffmpeg outputs
 *  at -framerate targetFps, so the wall-clock recording is shorter than the
 *  session, but the playback length matches reality because we slow back to
 *  1× during encoding (input fps × speed = source samples per real second). */

import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { config } from "./config.js";
import type { RawEvent } from "./chunks.js";
import { putOutput } from "./storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

/** Locate rrweb's bundled UMD + CSS so we can inject them into the
 *  headless page without depending on a CDN. We use the bare rrweb Replayer
 *  (not the Svelte rrweb-player) because it ships a stable UMD build.
 *
 *  rrweb's package.json has an `exports` map that hides ./package.json, so
 *  we can't `require.resolve("rrweb/package.json")`. Walk up from the main
 *  entry to find the dist/ directory instead. */
function rrwebAssets(): { script: string; css: string } {
  const fsSync = require("node:fs") as typeof import("node:fs");
  // Resolve any rrweb entry; the dist/ live as its sibling.
  const entry = require.resolve("rrweb");
  let dir = path.dirname(entry);
  // The entry usually IS .../rrweb/dist/rrweb.js. If not, walk up to find dist/.
  while (path.basename(dir) !== "dist" && dir !== path.dirname(dir)) {
    const candidate = path.join(dir, "dist");
    if (fsSync.existsSync(candidate)) { dir = candidate; break; }
    dir = path.dirname(dir);
  }
  if (path.basename(dir) !== "dist") {
    throw new Error(`rrweb dist directory not found near ${entry}`);
  }
  const candidatesJs = ["rrweb.umd.cjs", "rrweb.umd.min.cjs", "rrweb.cjs", "rrweb.js"];
  const candidatesCss = ["style.css", "rrweb.css"];
  const script = candidatesJs.map(n => path.join(dir, n)).find(p => fsSync.existsSync(p));
  const css = candidatesCss.map(n => path.join(dir, n)).find(p => fsSync.existsSync(p));
  if (!script) throw new Error(`no rrweb UMD bundle in ${dir}`);
  return { script, css: css ?? script };
}

interface RenderResult {
  videoKey: string;
  durationSec: number;
  frameCount: number;
}

function runCmd(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    p.stderr.on("data", b => {
      stderr += b.toString();
    });
    p.on("close", code => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-1500)}`));
    });
  });
}

/** Best-effort viewport detection from rrweb meta event (type 4). */
function detectViewport(events: RawEvent[]): { width: number; height: number } {
  for (const e of events) {
    if (e.type === 4 && e.data && typeof e.data === "object") {
      const d = e.data as { width?: number; height?: number };
      if (d.width && d.height) return { width: d.width, height: d.height };
    }
  }
  return { width: config.webViewportWidth, height: config.webViewportHeight };
}

export async function renderWeb(
  projectId: string,
  sessionId: string,
  events: RawEvent[],
): Promise<RenderResult> {
  const viewport = detectViewport(events);
  const tMin = events[0]!.timestamp as number;
  const rawTMax = events[events.length - 1]!.timestamp as number;
  // Trim to the first config.maxSourceMs of the session — long sessions
  // would otherwise hog the worker.
  const tMax = Math.min(rawTMax, tMin + config.maxSourceMs);
  let playEvents: RawEvent[] = events;
  if (tMax < rawTMax) {
    playEvents = events.filter(e => (e.timestamp as number) <= tMax);
  }
  const durationMs = Math.max(1000, tMax - tMin);

  const workDir = path.join(config.workDir, sessionId);
  const framesDir = path.join(workDir, "frames");
  await fs.mkdir(framesDir, { recursive: true });

  const browser = await chromium.launch({
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
    });
    const page = await context.newPage();

    // Minimal page — no network. We inject the bundled rrweb-player below.
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"/></head>
       <body style="margin:0;padding:0;background:#000;overflow:hidden">
         <div id="player" style="width:100vw;height:100vh"></div>
       </body></html>`,
      { waitUntil: "load" },
    );

    const assets = rrwebAssets();
    await page.addStyleTag({ path: assets.css });
    await page.addScriptTag({ path: assets.script });

    // rrweb is exposed on globalThis by the UMD bundle.
    await page.waitForFunction(
      () => typeof (window as unknown as { rrweb?: unknown }).rrweb !== "undefined",
      { timeout: 15_000 },
    );

    await page.evaluate(
      ({ events, speed }) => {
        const w = window as unknown as {
          rrweb: {
            Replayer: new (events: unknown[], opts: unknown) => {
              play: () => void;
              on: (ev: string, cb: () => void) => void;
              setConfig: (cfg: unknown) => void;
            };
          };
          __galachaFinished?: boolean;
        };
        const root = document.getElementById("player");
        if (!root) throw new Error("no #player root");
        const replayer = new w.rrweb.Replayer(events as unknown[], {
          root,
          liveMode: false,
          showWarning: false,
          showDebug: false,
          mouseTail: false,
        });
        replayer.setConfig({ speed });
        replayer.on("finish", () => {
          w.__galachaFinished = true;
        });
        replayer.play();
      },
      { events: playEvents, speed: config.webReplaySpeed },
    );

    // Start CDP screencast.
    const session = await context.newCDPSession(page);
    await session.send("Page.enable");
    let frameIdx = 0;
    const pending: Promise<void>[] = [];

    session.on("Page.screencastFrame", async ({ data, sessionId: cdpSid }) => {
      const idx = frameIdx++;
      const out = path.join(framesDir, `f${String(idx).padStart(6, "0")}.jpg`);
      const writeP = fs.writeFile(out, Buffer.from(data, "base64"));
      pending.push(writeP);
      try {
        await session.send("Page.screencastFrameAck", { sessionId: cdpSid });
      } catch {
        /* ignore */
      }
    });

    // Sample at targetFps × replaySpeed (because page runs at replaySpeed×).
    const everyNthFrame = Math.max(1, Math.round(60 / config.targetFps));
    await session.send("Page.startScreencast", {
      format: "jpeg",
      quality: 70,
      maxWidth: viewport.width,
      maxHeight: viewport.height,
      everyNthFrame,
    });

    // Wait for replay to finish (or hard cap at 3× the source duration / speed).
    const hardCapMs = Math.min(
      30 * 60 * 1000, // never longer than 30 min
      Math.max(60_000, (durationMs / config.webReplaySpeed) * 1.5),
    );
    const startedAt = Date.now();
    while (Date.now() - startedAt < hardCapMs) {
      const finished = await page.evaluate(
        () => (window as unknown as { __galachaFinished?: boolean }).__galachaFinished === true,
      );
      if (finished) break;
      await new Promise(r => setTimeout(r, 500));
    }

    await session.send("Page.stopScreencast").catch(() => {});
    await Promise.allSettled(pending);
    await context.close();
  } finally {
    await browser.close();
  }

  // ffmpeg → HLS. Input frames are at targetFps in real-time terms because
  // the replay ran at config.webReplaySpeed× and we sampled at the same
  // multiple, so 1 captured frame = 1 playback frame at config.targetFps.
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
    "scale=trunc(iw/2)*2:trunc(ih/2)*2",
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

  const baseKey = `${projectId}/${sessionId}/replay`;
  const entries = await fs.readdir(outDir);
  for (const name of entries) {
    const data = await fs.readFile(path.join(outDir, name));
    const ct = name.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t";
    await putOutput(`${baseKey}/${name}`, data, ct);
  }

  await fs.rm(workDir, { recursive: true, force: true });

  return {
    videoKey: `${baseKey}/index.m3u8`,
    durationSec: Math.round(durationMs / 1000),
    frameCount: 0,
  };
}
