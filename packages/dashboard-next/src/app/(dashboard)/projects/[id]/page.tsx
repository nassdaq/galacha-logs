"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import type { Project, Session, SessionsResponse } from "@/lib/types";
import { parseUserAgent, formatScreen } from "@/lib/device";
import { timezoneToCountry } from "@/lib/geo";
import {
  ArrowLeft,
  Monitor,
  Smartphone,
  Tablet,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Code,
} from "lucide-react";

const PAGE_SIZE = 15;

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

export default function ProjectDetailPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [totalSessions, setTotalSessions] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [snippetCopied, setSnippetCopied] = useState(false);

  const loadSessions = useCallback(async (p: number) => {
    setSessionsLoading(true);
    try {
      const data: SessionsResponse = await api.getSessions(projectId, p, PAGE_SIZE);
      setSessions(data.sessions);
      setTotalSessions(data.total);
      setPage(p);
    } catch {
      // handled by API client
    } finally {
      setSessionsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.getProjects();
        const found = data.projects.find((p) => p.id === projectId);
        if (found) setProject(found);
        await loadSessions(1);
      } catch {
        // handled
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId, loadSessions]);

  const totalPages = Math.max(1, Math.ceil(totalSessions / PAGE_SIZE));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  const snippet = project
    ? `<script src="https://sdk.galacha.me/sdk/latest/galacha.umd.js"></script>
<script>
  Galacha.init({
    projectKey: '${project.api_key}',
    // identifier: 'user@email.com',  // optional
    // traits: { plan: 'pro' },        // optional
  });
</script>`
    : "";

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setSnippetCopied(true);
      setTimeout(() => setSnippetCopied(false), 2000);
    } catch { /* clipboard not available */ }
  };

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      {/* Breadcrumb + header */}
      <div className="mb-5 shrink-0">
        <Link
          href="/projects"
          className="inline-flex items-center gap-1.5 text-[12px] font-medium mb-2 transition-colors"
          style={{ color: "var(--t-text-muted)" }}
          onMouseEnter={(e) => { e.currentTarget.style.color = "var(--t-glow)"; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = "var(--t-text-muted)"; }}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Projects
        </Link>
        <h1
          className="text-[22px] font-semibold tracking-tight"
          style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}
        >
          {loading ? (
            <span className="inline-block h-6 w-40 rounded animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
          ) : (
            project?.name || "Project"
          )}
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 min-h-0">
        {/* Left: API Key + Snippet */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          {/* Installation Instructions */}
          <div
            className="rounded-2xl p-5"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <div className="flex items-center justify-between mb-3">
              <h3
                className="text-[12px] font-medium uppercase tracking-wider"
                style={{ color: "var(--t-text-muted)" }}
              >
                Installation
              </h3>
              <button
                onClick={handleCopySnippet}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "var(--t-well-bg)"; }}
              >
                {snippetCopied ? (
                  <><Check className="w-3 h-3" /> Copied</>
                ) : (
                  <><Copy className="w-3 h-3" /> Copy</>
                )}
              </button>
            </div>

            <p className="text-[12px] mb-3 leading-relaxed" style={{ color: "var(--t-text-muted)" }}>
              Paste this snippet before the closing <code className="font-mono px-1 py-0.5 rounded text-[11px]" style={{ backgroundColor: "var(--t-well-bg)" }}>&lt;/body&gt;</code> tag of your HTML:
            </p>

            {project ? (
              <pre
                className="rounded-xl p-3 font-mono text-[11px] leading-relaxed overflow-x-auto"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-secondary)" }}
              >
                {snippet}
              </pre>
            ) : (
              <div className="h-24 rounded-xl animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
            )}
          </div>

          {/* Quick stats */}
          <div
            className="rounded-2xl p-5 flex items-center gap-4"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: "var(--t-well-bg)" }}
            >
              <Code className="w-[18px] h-[18px]" style={{ color: "var(--t-glow)" }} />
            </div>
            <div>
              <p className="text-[20px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                {loading ? "—" : totalSessions.toLocaleString()}
              </p>
              <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Total Sessions</p>
            </div>
          </div>
        </div>

        {/* Right: Sessions list */}
        <div className="lg:col-span-8 flex flex-col min-h-0">
          <div
            className="rounded-2xl p-5 flex-1 flex flex-col min-h-0"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <div className="flex items-center justify-between mb-4 shrink-0">
              <h3
                className="text-[12px] font-medium uppercase tracking-wider"
                style={{ color: "var(--t-text-muted)" }}
              >
                Sessions
              </h3>
              <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                {totalSessions > 0 ? `${totalSessions} total` : ""}
              </span>
            </div>

            {loading ? (
              <div className="space-y-3 flex-1">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse py-2.5">
                    <div className="w-8 h-8 rounded-lg" style={{ backgroundColor: "var(--t-skeleton)" }} />
                    <div className="flex-1">
                      <div className="h-3.5 rounded w-24 mb-1" style={{ backgroundColor: "var(--t-skeleton)" }} />
                      <div className="h-3 rounded w-40" style={{ backgroundColor: "var(--t-skeleton)" }} />
                    </div>
                    <div className="h-3.5 rounded w-12" style={{ backgroundColor: "var(--t-skeleton)" }} />
                  </div>
                ))}
              </div>
            ) : sessions.length === 0 ? (
              <div className="flex-1 flex items-center justify-center">
                <div className="text-center">
                  <div
                    className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3"
                    style={{ backgroundColor: "var(--t-well-bg)" }}
                  >
                    <Monitor className="w-6 h-6" style={{ color: "var(--t-text-muted)" }} />
                  </div>
                  <p className="text-[14px] font-medium" style={{ color: "var(--t-text)" }}>
                    No sessions yet
                  </p>
                  <p className="text-[12px] mt-1" style={{ color: "var(--t-text-faint)" }}>
                    Add the snippet to your site to start recording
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
                      className="flex items-center gap-3 py-2.5 px-1 rounded-lg group transition-colors"
                      style={{
                        borderBottom: idx < sessions.length - 1 ? "1px solid var(--t-separator)" : "none",
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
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
                          {session.user_identifier && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded font-medium truncate max-w-[100px]"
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
                    </Link>
                  );
                })}
              </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-3 mt-2 shrink-0" style={{ borderTop: "1px solid var(--t-separator)" }}>
                <button
                  onClick={() => hasPrev && loadSessions(page - 1)}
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
                  onClick={() => hasNext && loadSessions(page + 1)}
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
      </div>
    </div>
  );
}
