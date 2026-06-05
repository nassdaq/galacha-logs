/** Build the parallel meta.json that the dashboard loads alongside the HLS
 *  manifest. Holds everything the sidebar needs (clicks, network, errors,
 *  identifiers, touches) without re-fetching the raw event chunks. */

import { putOutput } from "./storage.js";
import type { RawEvent } from "./chunks.js";

interface MetaPayload {
  startTime: number;
  endTime: number;
  durationMs: number;
  clicks: Array<{ t: number; x: number; y: number; selector?: string }>;
  network: Array<{ t: number; method?: string; url?: string; status?: number; duration_ms?: number }>;
  errors: Array<{ t: number; message?: string; source?: string }>;
  console: Array<{ t: number; level: string; args: unknown[] }>;
  touches: Array<{ t: number; x: number; y: number; action?: string }>;
  identifier?: string;
}

export async function buildAndUploadMeta(
  projectId: string,
  sessionId: string,
  events: RawEvent[],
): Promise<string> {
  const meta: MetaPayload = {
    startTime: (events[0]?.timestamp as number) ?? 0,
    endTime: (events[events.length - 1]?.timestamp as number) ?? 0,
    durationMs: 0,
    clicks: [],
    network: [],
    errors: [],
    console: [],
    touches: [],
  };
  meta.durationMs = Math.max(0, meta.endTime - meta.startTime);

  for (const e of events) {
    const t = (e.timestamp as number) - meta.startTime;
    const type = e.type;

    if (type === "mouse_click_detail" && e.data) {
      const d = e.data as { x?: number; y?: number; selector?: string };
      if (d.x != null && d.y != null) {
        meta.clicks.push({ t, x: d.x, y: d.y, selector: d.selector });
      }
    } else if (type === "network_request" && e.data) {
      const d = e.data as {
        method?: string;
        url?: string;
        status?: number;
        duration_ms?: number;
      };
      meta.network.push({
        t,
        method: d.method,
        url: d.url,
        status: d.status,
        duration_ms: d.duration_ms,
      });
    } else if (type === "js_error" && e.data) {
      const d = e.data as { message?: string; source?: string };
      meta.errors.push({ t, message: d.message, source: d.source });
    } else if (type === "console" && e.data) {
      const d = e.data as { level?: string; args?: unknown[] };
      meta.console.push({ t, level: d.level ?? "log", args: d.args ?? [] });
    } else if (type === "touch") {
      const x = (e.x as number) ?? 0;
      const y = (e.y as number) ?? 0;
      const action = (e.action as string) ?? undefined;
      meta.touches.push({ t, x, y, action });
    } else if (type === "session_meta" && e.data) {
      const d = e.data as { userIdentifier?: string };
      if (d.userIdentifier) meta.identifier = d.userIdentifier;
    }
  }

  const key = `${projectId}/${sessionId}/replay/meta.json`;
  await putOutput(key, Buffer.from(JSON.stringify(meta)), "application/json");
  return key;
}
