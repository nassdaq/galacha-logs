import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import ReplayPlayer from "@/components/ReplayPlayer";
import { MobileReplayPlayer } from "@/components/MobileReplayPlayer";
import type { SessionDetail } from "@/lib/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

const MOBILE_PLATFORMS = new Set(["react-native", "flutter", "swift", "kotlin"]);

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

  // Detect mobile from session metadata — route to the right player immediately.
  // This avoids loading the entire web replay pipeline (rrweb, segment caching, etc.)
  // for native app sessions that use canvas-based frame rendering.
  const platform = (detail?.session?.metadata as Record<string, unknown>)?.platform as string | undefined;
  const isMobile = platform ? MOBILE_PLATFORMS.has(platform) : false;

  if (isMobile) {
    return (
      <MobileReplayPlayer
        sessionId={sessionId}
        preloadedDetail={detail}
      />
    );
  }

  return (
    <ReplayPlayer
      sessionId={sessionId}
      preloadedDetail={detail}
    />
  );
}
