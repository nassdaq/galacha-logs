/** Renderer configuration — all from env, fail loudly if anything required is missing. */

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  // Galacha API — the renderer claims jobs and reports completion via these endpoints.
  apiBaseUrl: optional("API_BASE_URL", "http://127.0.0.1:3001"),
  rendererToken: required("RENDERER_TOKEN"),

  // MinIO backend (always present — also where we WRITE the HLS bundle).
  s3Endpoint: required("S3_ENDPOINT"),
  s3Region: optional("S3_REGION", "us-east-1"),
  s3AccessKey: required("S3_ACCESS_KEY"),
  s3SecretKey: required("S3_SECRET_KEY"),
  s3Bucket: required("S3_BUCKET"),

  // R2 backend (optional — only configured if the api writes some sessions to
  // R2). Renderer reads chunks from whichever backend the session was stamped
  // on; rendered HLS lands on whichever backend OUTPUT_BACKEND points at.
  r2AccountId: process.env.R2_ACCOUNT_ID,
  r2AccessKey: process.env.R2_ACCESS_KEY_ID,
  r2SecretKey: process.env.R2_SECRET_ACCESS_KEY,
  r2Bucket: process.env.R2_BUCKET,

  // Which backend the renderer writes rendered HLS to. Should match
  // REPLAY_OUTPUT_BACKEND on the api so the dashboard can read it back.
  outputBackend: optional("OUTPUT_BACKEND", "minio"),

  // Loop pacing.
  pollIntervalMs: Number(optional("POLL_INTERVAL_MS", "15000")),
  // Concurrent renders allowed per worker. Each render spawns ffmpeg + maybe Chromium.
  maxConcurrent: Number(optional("MAX_CONCURRENT", "1")),

  // Output tuning.
  // Mobile: source FPS comes from the SDK config. We target 15 fps playback so HLS
  // duration matches wall-clock; ffmpeg interpolates.
  targetFps: Number(optional("TARGET_FPS", "15")),
  hlsSegmentSec: Number(optional("HLS_SEGMENT_SEC", "4")),
  // CRF 28 for 480p ~ ~250 kbps — bandwidth-friendly for TZ. Bump down for quality.
  crf: Number(optional("CRF", "28")),
  preset: optional("PRESET", "veryfast"),

  // Web pipeline — only used when capture mode is rrweb.
  webViewportWidth: Number(optional("WEB_VIEWPORT_W", "1280")),
  webViewportHeight: Number(optional("WEB_VIEWPORT_H", "720")),
  // Replay speed multiplier — 2x cuts render wall-clock in half but Chrome stays cheap.
  webReplaySpeed: Number(optional("WEB_REPLAY_SPEED", "2")),

  // Per-render source-duration cap. Anything longer is truncated to the
  // first N ms of session time before rendering. Keeps each video small
  // (~5–10 min playback) and the queue moving — long marathon sessions
  // would otherwise pin the worker for half an hour each.
  maxSourceMs: Number(optional("MAX_SOURCE_MS", "600000")),

  workDir: optional("WORK_DIR", "/tmp/galacha-renderer"),
} as const;
