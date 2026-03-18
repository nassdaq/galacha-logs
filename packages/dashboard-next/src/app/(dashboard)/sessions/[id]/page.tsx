import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import ReplayPlayer from "@/components/ReplayPlayer";
import type { SessionDetail } from "@/lib/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

/** Server-side: fetch ONLY session detail (lightweight, ~50ms) */
async function loadSessionDetail(
  sessionId: string,
  token: string,
): Promise<SessionDetail | null> {
  const res = await fetch(`${API_BASE}/sessions/${sessionId}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!res.ok) {
    if (res.status === 401) redirect("/login");
    return null;
  }

  return res.json();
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

  // Only fetch session detail (fast!) — segments load client-side progressively
  const detail = await loadSessionDetail(sessionId, token);

  return (
    <ReplayPlayer
      sessionId={sessionId}
      preloadedDetail={detail}
    />
  );
}
