import { cookies } from "next/headers";
import type { SessionDetail } from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

/** Server-side API client that reads auth token from cookies */
async function serverFetch<T>(path: string): Promise<T> {
  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value;

  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      Authorization: token ? `Bearer ${token}` : "",
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`API error: ${res.status}`);
  }

  return res.json();
}

export async function getSessionDetail(id: string): Promise<SessionDetail> {
  return serverFetch<SessionDetail>(`/sessions/${id}`);
}

export async function getSegmentData(
  sessionId: string,
  seq: number,
): Promise<unknown[]> {
  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value;

  const res = await fetch(
    `${API_BASE}/sessions/${sessionId}/segments/${seq}`,
    {
      headers: {
        Authorization: token ? `Bearer ${token}` : "",
      },
      cache: "no-store",
    },
  );

  if (!res.ok) {
    throw new Error(`Failed to fetch segment ${seq}: ${res.status}`);
  }

  return res.json();
}
