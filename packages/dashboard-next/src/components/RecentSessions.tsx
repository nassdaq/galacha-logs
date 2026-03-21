"use client";

import { useEffect } from "react";
import Link from "next/link";
import type { Session } from "@/lib/types";
import { Monitor, Smartphone, Tablet, ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { parseUserAgent, formatScreen } from "@/lib/device";
import { timezoneToCountry, countryNameToFlag, codeToFlag } from "@/lib/geo";
import { prefetchSegments } from "@/components/ReplayPlayer";

interface Props {
  sessions: Session[];
  loading?: boolean;
  page?: number;
  totalSessions?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  paginationLoading?: boolean;
  onSessionDeleted?: () => void;
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

function formatTimeAgo(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

function DeviceIcon({ device }: { device: string }) {
  const style = { color: "var(--t-glow)" };
  if (device === "Mobile") return <Smartphone className="w-3.5 h-3.5" style={style} />;
  if (device === "Tablet") return <Tablet className="w-3.5 h-3.5" style={style} />;
  return <Monitor className="w-3.5 h-3.5" style={style} />;
}

/** Build location string from session metadata — tries GeoIP first, falls back to timezone */
function getLocation(meta: Record<string, unknown>): string | null {
  // 1. GeoIP data (injected by backend from IP lookup)
  const city = meta.city as string | undefined;
  const country = meta.country as string | undefined;
  const code = meta.countryCode as string | undefined;

  if (city && country) {
    const flag = code ? codeToFlag(code) : countryNameToFlag(country);
    return `${flag} ${city}, ${code || country}`;
  }
  if (country) {
    const flag = code ? codeToFlag(code) : countryNameToFlag(country);
    return `${flag} ${code || country}`;
  }

  // 2. Timezone fallback (from SDK — always present in session_meta)
  const tz = meta.timezone as string | undefined;
  const tzInfo = timezoneToCountry(tz);
  if (tzInfo) return `${tzInfo.flag} ${tzInfo.code}`;

  return null;
}

export default function RecentSessions({
  sessions,
  loading,
  page = 1,
  totalSessions = 0,
  pageSize = 10,
  onPageChange,
  paginationLoading,
  onSessionDeleted,
}: Props) {
  const totalPages = Math.max(1, Math.ceil(totalSessions / pageSize));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  // Auto-prefetch segments for visible sessions (first 3) on page load
  useEffect(() => {
    if (sessions.length === 0) return;
    // Prefetch first 3 sessions after a short delay to not block page render
    const timer = setTimeout(() => {
      sessions.slice(0, 3).forEach((s) => prefetchSegments(s.id));
    }, 1000);
    return () => clearTimeout(timer);
  }, [sessions]);

  if (loading) {
    return (
      <div
        className="rounded-2xl p-5 h-full flex flex-col"
        style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
      >
        <h3 className="text-[13px] font-medium uppercase tracking-wider mb-4" style={{ color: "var(--t-text-muted)" }}>
          Recent Sessions
        </h3>
        <div className="space-y-3 flex-1">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 animate-pulse py-2">
              <div className="w-8 h-8 rounded-lg" style={{ backgroundColor: "var(--t-skeleton)" }} />
              <div className="flex-1">
                <div className="h-3.5 rounded w-20 mb-1" style={{ backgroundColor: "var(--t-skeleton)" }} />
                <div className="h-3 rounded w-14" style={{ backgroundColor: "var(--t-skeleton)" }} />
              </div>
              <div className="h-3.5 rounded w-10" style={{ backgroundColor: "var(--t-skeleton)" }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-2xl p-5 h-full flex flex-col"
      style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4 shrink-0">
        <h3 className="text-[13px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
          Recent Sessions
        </h3>
        <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>
          {totalSessions > 0 ? `${totalSessions} total` : "Latest"}
        </span>
      </div>

      {sessions.length === 0 ? (
        <p className="text-[13px] text-center py-8 flex-1 flex items-center justify-center" style={{ color: "var(--t-text-faint)" }}>
          No sessions recorded yet
        </p>
      ) : (
        <div className={`flex-1 overflow-y-auto min-h-0 -mr-2 pr-2 ${paginationLoading ? "opacity-50 pointer-events-none" : ""} transition-opacity`}>
          {sessions.map((session, idx) => {
            const durationMs =
              session.end_time && session.start_time
                ? new Date(session.end_time).getTime() -
                  new Date(session.start_time).getTime()
                : 0;

            const meta = session.metadata || {};
            const info = parseUserAgent(meta.userAgent as string | undefined);
            const screen = formatScreen(meta.screenWidth, meta.screenHeight);
            const locationLabel = getLocation(meta);

            return (
              <Link
                key={session.id}
                href={`/sessions/${session.id}`}
                className="flex items-center gap-3 py-2.5 px-1 rounded-lg group transition-colors"
                style={{
                  borderBottom: idx < sessions.length - 1 ? "1px solid var(--t-separator)" : "none",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--t-hover)";
                  // Prefetch segment data on hover — by the time user clicks, data is cached
                  prefetchSegments(session.id);
                }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; }}
              >
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: "var(--t-well-bg)" }}
                >
                  <DeviceIcon device={info.device} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-medium truncate" style={{ fontFamily: "Roboto Mono", color: "var(--t-text)" }}>
                      {session.id.slice(0, 8)}
                    </p>
                    {info.os !== "Unknown" && (
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                        style={{ color: "var(--t-badge-text)", backgroundColor: "var(--t-badge-bg)" }}
                      >
                        {info.os}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                    {formatTimeAgo(session.start_time)} · {session.total_events} events
                    {info.browser !== "Unknown" && ` · ${info.browser}`}
                    {screen !== "Unknown" && ` · ${screen}`}
                    {locationLabel && ` · ${locationLabel}`}
                  </p>
                </div>

                <span className="text-[13px] font-medium" style={{ fontFamily: "Roboto Mono", color: "var(--t-text-secondary)" }}>
                  {formatDuration(durationMs)}
                </span>

                {/* Delete button on hover */}
                <button
                  className="opacity-0 group-hover:opacity-100 transition-opacity w-6 h-6 rounded flex items-center justify-center shrink-0 ml-1"
                  style={{ color: "var(--t-text-faint)" }}
                  title="Delete session"
                  onClick={async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!confirm("Delete this session? Credit will be refunded.")) return;
                    try {
                      await api.deleteSession(session.id);
                      onSessionDeleted?.();
                    } catch {}
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = "#e53e3e"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = "var(--t-text-faint)"; }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </Link>
            );
          })}
        </div>
      )}

      {/* Pagination controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-3 mt-2 shrink-0" style={{ borderTop: "1px solid var(--t-separator)" }}>
          <button
            onClick={() => hasPrev && onPageChange?.(page - 1)}
            disabled={!hasPrev || paginationLoading}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            style={{ color: "var(--t-text-secondary)", backgroundColor: hasPrev ? "var(--t-well-bg)" : "transparent" }}
            onMouseEnter={(e) => { if (hasPrev) e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
            onMouseLeave={(e) => { if (hasPrev) e.currentTarget.style.backgroundColor = "var(--t-well-bg)"; }}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>

          <span className="text-[11px] font-medium" style={{ color: "var(--t-text-faint)" }}>
            {paginationLoading ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 border-2 rounded-full animate-spin" style={{ borderColor: "var(--t-text-faint)", borderTopColor: "transparent" }} />
                Loading...
              </span>
            ) : (
              `Page ${page} of ${totalPages}`
            )}
          </span>

          <button
            onClick={() => hasNext && onPageChange?.(page + 1)}
            disabled={!hasNext || paginationLoading}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            style={{ color: "var(--t-text-secondary)", backgroundColor: hasNext ? "var(--t-well-bg)" : "transparent" }}
            onMouseEnter={(e) => { if (hasNext) e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
            onMouseLeave={(e) => { if (hasNext) e.currentTarget.style.backgroundColor = "var(--t-well-bg)"; }}
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
