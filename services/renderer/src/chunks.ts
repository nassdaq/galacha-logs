/** Fetch + decompress all chunks for a session into a flat event array. */

import pako from "pako";
import { listSessionChunks, getObject } from "./storage.js";

export interface RawEvent {
  type?: string | number;
  timestamp?: number;
  data?: unknown;
  // rrweb event shape may differ from mobile events; both go through as-is.
  [k: string]: unknown;
}

export interface SessionEvents {
  events: RawEvent[];
  // Detected capture mode based on event types seen.
  kind: "rrweb" | "mobile" | "unknown";
}

export async function loadSessionEvents(
  backend: string,
  projectId: string,
  sessionId: string,
): Promise<SessionEvents> {
  const keys = await listSessionChunks(backend, projectId, sessionId);
  const events: RawEvent[] = [];

  for (const key of keys) {
    const buf = await getObject(backend, key);
    const decompressed = pako.ungzip(new Uint8Array(buf), { to: "string" });
    const arr = JSON.parse(decompressed) as RawEvent[];
    for (const e of arr) events.push(e);
  }

  // Detect kind. rrweb events have numeric `type` 0..7. Mobile events use
  // string types like 'screen_snapshot', 'screen_diff', 'touch', 'view_tree_snapshot'.
  let mobileMarkers = 0;
  let rrwebMarkers = 0;
  for (const e of events) {
    const t = e.type;
    if (typeof t === "number") rrwebMarkers++;
    else if (
      typeof t === "string" &&
      (t === "screen_snapshot" ||
        t === "screen_diff" ||
        t === "touch" ||
        t === "view_tree_snapshot")
    ) {
      mobileMarkers++;
    }
  }

  let kind: SessionEvents["kind"] = "unknown";
  if (rrwebMarkers > mobileMarkers && rrwebMarkers > 0) kind = "rrweb";
  else if (mobileMarkers > 0) kind = "mobile";

  return { events, kind };
}
