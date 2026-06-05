/** Renderer worker: poll → claim → render → upload → ack. */

import { promises as fs } from "node:fs";
import { config } from "./config.js";
import { GalachaApi, RenderJob } from "./api.js";
import { loadSessionEvents } from "./chunks.js";
import { renderMobile } from "./renderMobile.js";
import { renderWeb } from "./renderWeb.js";
import { buildAndUploadMeta } from "./meta.js";

const api = new GalachaApi();

async function processJob(job: RenderJob): Promise<void> {
  console.log(`[render] starting ${job.id} (project=${job.project_id})`);
  const t0 = Date.now();

  const { events, kind } = await loadSessionEvents(job.storage_backend, job.project_id, job.id);
  if (events.length === 0) {
    throw new Error("no events found for session");
  }
  console.log(`[render] ${job.id}: ${events.length} events, kind=${kind}`);

  let result;
  if (kind === "mobile") {
    result = await renderMobile(job.project_id, job.id, events);
  } else if (kind === "rrweb") {
    result = await renderWeb(job.project_id, job.id, events);
  } else {
    throw new Error(`unknown capture kind for session ${job.id}`);
  }

  const metaKey = await buildAndUploadMeta(job.project_id, job.id, events);
  await api.complete(job.id, result.videoKey, metaKey);

  const took = Math.round((Date.now() - t0) / 1000);
  console.log(
    `[render] done ${job.id} (${result.durationSec}s session, ${result.frameCount} frames, ${took}s wall)`,
  );
}

async function tick(): Promise<boolean> {
  const job = await api.nextJob();
  if (!job) return false;
  try {
    await processJob(job);
  } catch (err: unknown) {
    const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
    console.error(`[render] FAILED ${job.id}: ${msg}`);
    try {
      await api.fail(job.id, msg);
    } catch (ackErr) {
      console.error(`[render] could not report failure for ${job.id}:`, ackErr);
    }
  }
  return true;
}

async function main(): Promise<void> {
  await fs.mkdir(config.workDir, { recursive: true });
  console.log(`[renderer] up. API=${config.apiBaseUrl} S3=${config.s3Endpoint} bucket=${config.s3Bucket}`);

  let shuttingDown = false;
  const shutdown = () => {
    shuttingDown = true;
    console.log("[renderer] shutting down...");
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  while (!shuttingDown) {
    try {
      const didWork = await tick();
      if (!didWork) {
        await new Promise(r => setTimeout(r, config.pollIntervalMs));
      }
    } catch (err) {
      console.error("[renderer] poll loop error:", err);
      await new Promise(r => setTimeout(r, config.pollIntervalMs));
    }
  }
  process.exit(0);
}

main().catch(err => {
  console.error("[renderer] fatal:", err);
  process.exit(1);
});
