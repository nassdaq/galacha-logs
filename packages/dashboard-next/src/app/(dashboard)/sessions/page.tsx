"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { Project, Session, SessionsResponse } from "@/lib/types";
import { parseUserAgent, formatScreen } from "@/lib/device";
import { timezoneToCountry } from "@/lib/geo";
import {
  Monitor,
  Smartphone,
  Tablet,
  ChevronLeft,
  ChevronRight,
  Play,
  Filter,
  Search,
} from "lucide-react";

const PAGE_SIZE = 20;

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

function getLocation(meta: Record<string, unknown>): string | null {
  const city = meta.city as string | undefined;
  const country = meta.country as string | undefined;
  const code = meta.countryCode as string | undefined;
  if (city && country) return `${city}, ${code || country}`;
  if (country) return code || country;
  const tz = meta.timezone as string | undefined;
  const tzInfo = timezoneToCountry(tz);
  if (tzInfo) return `${tzInfo.flag} ${tzInfo.code}`;
  return null;
}

export default function SessionsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [totalSessions, setTotalSessions] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSessions = useCallback(async (projectId: string, p: number, search?: string) => {
    setSessionsLoading(true);
    try {
      const data: SessionsResponse = await api.getSessions(projectId, p, PAGE_SIZE, search);
      setSessions(data.sessions);
      setTotalSessions(data.total);
      setPage(p);
    } catch {
      // handled
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.getProjects();
        setProjects(data.projects);
        if (data.projects.length > 0) {
          const firstId = data.projects[0].id;
          setSelectedProjectId(firstId);
          await loadSessions(firstId, 1);
        }
      } catch {
        // handled
      } finally {
        setLoading(false);
      }
    })();
  }, [loadSessions]);

  const handleProjectChange = (projectId: string) => {
    setSelectedProjectId(projectId);
    setPage(1);
    loadSessions(projectId, 1, activeSearch || undefined);
  };

  const handlePageChange = (p: number) => {
    if (selectedProjectId) {
      loadSessions(selectedProjectId, p, activeSearch || undefined);
    }
  };

  const handleSearch = (value: string) => {
    setSearchQuery(value);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      setActiveSearch(value);
      setPage(1);
      if (selectedProjectId) {
        loadSessions(selectedProjectId, 1, value || undefined);
      }
    }, 400);
  };

  const totalPages = Math.max(1, Math.ceil(totalSessions / PAGE_SIZE));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      {/* Header */}
      <div className="flex items-center justify-between mb-5 shrink-0">
        <div>
          <h1
            className="text-[22px] font-semibold tracking-tight"
            style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}
          >
            Sessions
          </h1>
          <p className="text-[13px] mt-1" style={{ color: "var(--t-text-muted)" }}>
            Browse and replay recorded user sessions
          </p>
        </div>

        {/* Project filter */}
        {projects.length > 1 && (
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5" style={{ color: "var(--t-text-muted)" }} />
            <select
              value={selectedProjectId || ""}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="text-[12px] font-medium px-3 py-1.5 rounded-lg border-none outline-none cursor-pointer"
              style={{
                backgroundColor: "var(--t-well-bg)",
                color: "var(--t-text)",
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Sessions panel */}
      <div
        className="rounded-2xl p-5 flex-1 flex flex-col min-h-0"
        style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
      >
        {/* Panel header + search */}
        <div className="flex items-center justify-between mb-4 shrink-0 gap-3">
          <h3
            className="text-[12px] font-medium uppercase tracking-wider shrink-0"
            style={{ color: "var(--t-text-muted)" }}
          >
            {selectedProjectId
              ? `${projects.find((p) => p.id === selectedProjectId)?.name || "Project"} Sessions`
              : "All Sessions"}
          </h3>
          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: "var(--t-text-faint)" }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearch(e.target.value)}
                placeholder="Search by identifier..."
                className="pl-8 pr-3 py-1.5 rounded-lg text-[12px] outline-none w-[180px]"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
              />
            </div>
            <span className="text-[11px] shrink-0" style={{ color: "var(--t-text-faint)" }}>
              {totalSessions > 0 ? `${totalSessions} total` : ""}
            </span>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 flex-1">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 animate-pulse py-2.5">
                <div className="w-8 h-8 rounded-lg" style={{ backgroundColor: "var(--t-skeleton)" }} />
                <div className="flex-1">
                  <div className="h-3.5 rounded w-24 mb-1" style={{ backgroundColor: "var(--t-skeleton)" }} />
                  <div className="h-3 rounded w-48" style={{ backgroundColor: "var(--t-skeleton)" }} />
                </div>
                <div className="h-3.5 rounded w-12" style={{ backgroundColor: "var(--t-skeleton)" }} />
              </div>
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4"
                style={{ backgroundColor: "var(--t-well-bg)" }}
              >
                <Play className="w-7 h-7" style={{ color: "var(--t-text-muted)" }} />
              </div>
              <p className="text-[15px] font-medium" style={{ color: "var(--t-text)" }}>
                No sessions recorded
              </p>
              <p className="text-[12px] mt-1 max-w-xs mx-auto" style={{ color: "var(--t-text-faint)" }}>
                Install the Galacha SDK on your website to start capturing sessions.
              </p>
            </div>
          </div>
        ) : (
          <div className={`flex-1 overflow-y-auto min-h-0 -mr-2 pr-2 ${sessionsLoading ? "opacity-50 pointer-events-none" : ""} transition-opacity`}>
            {sessions.map((session, idx) => {
              const durationMs =
                session.end_time && session.start_time
                  ? new Date(session.end_time).getTime() - new Date(session.start_time).getTime()
                  : 0;
              const meta = session.metadata || {};
              const info = parseUserAgent(meta.userAgent as string | undefined);
              const screen = formatScreen(meta.screenWidth, meta.screenHeight);
              const locationLabel = getLocation(meta);

              return (
                <Link
                  key={session.id}
                  href={`/sessions/${session.id}`}
                  className="flex items-center gap-3 py-3 px-2 rounded-lg group transition-colors"
                  style={{
                    borderBottom: idx < sessions.length - 1 ? "1px solid var(--t-separator)" : "none",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; }}
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: "var(--t-well-bg)" }}
                  >
                    <DeviceIcon device={info.device} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[13px] font-medium" style={{ fontFamily: "Roboto Mono", color: "var(--t-text)" }}>
                        {session.id.slice(0, 8)}
                      </p>
                      {session.user_identifier && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded font-medium truncate max-w-[120px]"
                          style={{ color: "var(--t-badge-text)", backgroundColor: "var(--t-badge-bg)" }}
                        >
                          {session.user_identifier}
                        </span>
                      )}
                      {info.os !== "Unknown" && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                          style={{ color: "var(--t-badge-text)", backgroundColor: "var(--t-badge-bg)" }}
                        >
                          {info.os}
                        </span>
                      )}
                      {info.browser !== "Unknown" && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded font-medium hidden sm:inline"
                          style={{ color: "var(--t-badge-text)", backgroundColor: "var(--t-badge-bg)" }}
                        >
                          {info.browser}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] mt-0.5" style={{ color: "var(--t-text-faint)" }}>
                      {formatTimeAgo(session.start_time)} · {session.total_events} events
                      {screen !== "Unknown" && ` · ${screen}`}
                      {locationLabel && ` · ${locationLabel}`}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[13px] font-medium block" style={{ fontFamily: "Roboto Mono", color: "var(--t-text-secondary)" }}>
                      {formatDuration(durationMs)}
                    </span>
                    <span
                      className="text-[10px] opacity-0 group-hover:opacity-100 transition-opacity font-medium"
                      style={{ color: "var(--t-glow)" }}
                    >
                      Replay &rarr;
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-3 mt-2 shrink-0" style={{ borderTop: "1px solid var(--t-separator)" }}>
            <button
              onClick={() => hasPrev && handlePageChange(page - 1)}
              disabled={!hasPrev || sessionsLoading}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ color: "var(--t-text-secondary)", backgroundColor: hasPrev ? "var(--t-well-bg)" : "transparent" }}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>

            <span className="text-[11px] font-medium" style={{ color: "var(--t-text-faint)" }}>
              {sessionsLoading ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 border-2 rounded-full animate-spin" style={{ borderColor: "var(--t-text-faint)", borderTopColor: "transparent" }} />
                  Loading...
                </span>
              ) : (
                `Page ${page} of ${totalPages}`
              )}
            </span>

            <button
              onClick={() => hasNext && handlePageChange(page + 1)}
              disabled={!hasNext || sessionsLoading}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ color: "var(--t-text-secondary)", backgroundColor: hasNext ? "var(--t-well-bg)" : "transparent" }}
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
