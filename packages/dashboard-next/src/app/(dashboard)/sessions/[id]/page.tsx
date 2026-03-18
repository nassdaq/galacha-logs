import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import ReplayPlayer from "@/components/ReplayPlayer";
import type { SessionDetail } from "@/lib/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

/** Server-side: fetch ONLY session detail (lightweight, ~50ms).
 *  Returns null on any failure — client component will retry via API client. */
async function loadSessionDetail(
  sessionId: string,
  token: string,
): Promise<SessionDetail | null> {
  try {
    const res = await fetch(`${API_BASE}/sessions/${sessionId}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000), // 5s timeout — don't block page render
    });

    if (!res.ok) {
      if (res.status === 401) redirect("/login");
      return null;
    }

    return res.json();
  } catch {
    // Network error, timeout, etc. — fall through to client-side loading
    return null;
  }
}

export default async function SessionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: sessionId } = await params;

  const cookieStore = await cookies();
  const token = cookieStore.get("galacha_token")?.value;

  if (!token) {
    redirect("/login");
  }

  // Try to preload session detail server-side (fast path).
  // If it fails, the client component will load it via the API client.
  const detail = await loadSessionDetail(sessionId, token);

  return (
    <ReplayPlayer
      sessionId={sessionId}
      preloadedDetail={detail}
    />
  );
}
