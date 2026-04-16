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

/** Detect mobile session from metadata.
 *  Checks: explicit platform field, OR deviceModel without userAgent (RN-specific). */
function isMobileSession(detail: SessionDetail | null): boolean {
  if (!detail) return false;
  const meta = (detail.session.metadata || {}) as Record<string, unknown>;

  // Primary: explicit platform from SDK
  const platform = meta.platform as string | undefined;
  if (platform && MOBILE_PLATFORMS.has(platform)) return true;

  // Fallback: deviceModel without userAgent means mobile SDK
  // (web SDK always sends userAgent; RN SDK sends deviceModel instead)
  if (!meta.userAgent && (meta.deviceModel || meta.device)) return true;

  return false;
}

export default async function SessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id: sessionId } = await params;
  const sp = await searchParams;
  const autoplay = sp?.autoplay === "1" || sp?.autoplay === "true";

  const cookieStore = await cookies();
  const token = cookieStore.get("galacha_token")?.value;

  if (!token) {
    redirect("/login");
  }

  const detail = await loadSessionDetail(sessionId, token);

  if (isMobileSession(detail)) {
    return (
      <MobileReplayPlayer
        sessionId={sessionId}
        preloadedDetail={detail}
        autoplay={autoplay}
      />
    );
  }

  return (
    <ReplayPlayer
      sessionId={sessionId}
      preloadedDetail={detail}
      autoplay={autoplay}
    />
  );
}
