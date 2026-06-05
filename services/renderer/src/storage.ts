/** S3-compatible storage helpers. Maintains one S3 client per stamped backend
 *  ("minio" + optional "r2") so a single renderer can serve sessions from
 *  either. Output (HLS bundle + meta.json) always goes to the local MinIO
 *  bucket so the dashboard's replay-asset proxy stays simple. */

import {
  S3Client,
  ListObjectsV2Command,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import { config } from "./config.js";

interface BackendClient {
  client: S3Client;
  bucket: string;
}

const clients = new Map<string, BackendClient>();

// "minio" — the local MinIO; required.
clients.set("minio", {
  client: new S3Client({
    region: config.s3Region,
    endpoint: config.s3Endpoint,
    credentials: {
      accessKeyId: config.s3AccessKey,
      secretAccessKey: config.s3SecretKey,
    },
    forcePathStyle: true,
  }),
  bucket: config.s3Bucket,
});

// "r2" — optional Cloudflare R2. Skipped if env not set.
if (config.r2AccountId && config.r2AccessKey && config.r2SecretKey && config.r2Bucket) {
  clients.set("r2", {
    client: new S3Client({
      region: "auto",
      endpoint: `https://${config.r2AccountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.r2AccessKey,
        secretAccessKey: config.r2SecretKey,
      },
      // R2 supports virtual-hosted-style; path-style also works and is safer
      // across S3 SDK versions.
      forcePathStyle: false,
    }),
    bucket: config.r2Bucket,
  });
}

function pick(backendName: string): BackendClient {
  const c = clients.get(backendName);
  if (!c) throw new Error(`no S3 client configured for backend "${backendName}"`);
  return c;
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** List + sort all event chunks for a session, ascending by embedded timestamp. */
export async function listSessionChunks(
  backend: string,
  projectId: string,
  sessionId: string,
): Promise<string[]> {
  const { client, bucket } = pick(backend);
  const prefix = `${projectId}/${sessionId}/`;
  const keys: { key: string; ts: number }[] = [];
  let token: string | undefined;
  do {
    const resp = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: token,
      }),
    );
    for (const obj of resp.Contents ?? []) {
      const key = obj.Key!;
      const rel = key.slice(prefix.length);
      if (rel.includes("/")) continue; // skip nested replay/ output
      if (!rel.endsWith(".json.gz")) continue;
      let ts: number = 0;
      const m = rel.match(/^chunk-(\d+)-/);
      if (m) ts = Number(m[1]);
      else {
        const idx = Number(rel.replace(".json.gz", ""));
        if (Number.isFinite(idx)) ts = idx;
      }
      keys.push({ key, ts });
    }
    token = resp.NextContinuationToken;
  } while (token);

  keys.sort((a, b) => a.ts - b.ts || a.key.localeCompare(b.key));
  return keys.map(k => k.key);
}

export async function getObject(backend: string, key: string): Promise<Buffer> {
  const { client, bucket } = pick(backend);
  const resp = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!resp.Body) throw new Error(`Empty body for ${key}`);
  return streamToBuffer(resp.Body as Readable);
}

/** Output (HLS + meta) goes to whichever backend `OUTPUT_BACKEND` points at.
 *  The api side reads from the matching `REPLAY_OUTPUT_BACKEND` to serve
 *  /sessions/:id/replay/*. Keep the two in sync. */
export async function putOutput(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<void> {
  const { client, bucket } = pick(config.outputBackend);
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}
