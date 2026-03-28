"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import type { Project, ProjectMember, Session, SessionsResponse } from "@/lib/types";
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
  Play,
  Users,
  UserPlus,
  X,
  Mail,
  CreditCard,
  Laptop,
  BarChart3,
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
  const [totalEvents, setTotalEvents] = useState(0);
  const [credits, setCredits] = useState<{ credits: number; remaining: number } | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("viewer");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [ghResults, setGhResults] = useState<{ login: string; avatar_url: string }[]>([]);
  const [ghSearching, setGhSearching] = useState(false);
  const ghTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [snippetCopied, setSnippetCopied] = useState(false);

  const loadSessions = useCallback(async (p: number) => {
    setSessionsLoading(true);
    try {
      const data: SessionsResponse = await api.getSessions(projectId, p, PAGE_SIZE);
      setSessions(data.sessions);
      setTotalSessions(data.total);
      setTotalEvents(data.total_events);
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
        const [projData, credData] = await Promise.all([
          api.getProjects(),
          api.getCredits().catch(() => null),
        ]);
        const found = projData.projects.find((p) => p.id === projectId);
        if (found) setProject(found);
        if (credData) setCredits(credData);
        await loadSessions(1);
      } catch {
        // handled
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId, loadSessions]);

  const loadMembers = useCallback(async () => {
    try {
      const data = await api.getProjectMembers(projectId);
      setMembers(data.members);
    } catch { /* ignore */ }
  }, [projectId]);

  useEffect(() => { loadMembers(); }, [loadMembers]);

  const handleInvite = async () => {
    if (!inviteEmail || !inviteEmail.includes("@")) { setInviteError("Enter a valid email"); return; }
    setInviting(true);
    setInviteError("");
    try {
      await api.inviteProjectMember(projectId, inviteEmail, inviteRole, inviteGhLogin || undefined);
      setInviteEmail("");
      setInviteGhLogin(null);
      await loadMembers();
    } catch (e) {
      setInviteError(e instanceof Error ? e.message : "Failed to invite");
    } finally {
      setInviting(false);
    }
  };

  const handleRemove = async (email: string) => {
    try {
      await api.removeProjectMember(projectId, email);
      await loadMembers();
    } catch { /* ignore */ }
  };

  const handleInviteInput = (val: string) => {
    setInviteEmail(val);
    if (ghTimerRef.current) clearTimeout(ghTimerRef.current);
    // If it looks like an email, don't search GitHub
    if (val.includes("@") || val.length < 2) { setGhResults([]); return; }
    setGhSearching(true);
    ghTimerRef.current = setTimeout(async () => {
      try {
        const results = await api.searchGithubUsers(val);
        setGhResults(results.slice(0, 5));
      } catch { setGhResults([]); }
      setGhSearching(false);
    }, 400);
  };

  const [inviteGhLogin, setInviteGhLogin] = useState<string | null>(null);

  const selectGhUser = (login: string) => {
    setInviteEmail(`${login}@users.noreply.github.com`);
    setInviteGhLogin(login);
    setGhResults([]);
  };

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
        <div className="lg:col-span-4 flex flex-col gap-5 min-h-0">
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

          {/* Quick stats + Credits + OS */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Sessions", value: loading ? "—" : totalSessions.toLocaleString(), icon: Play, color: "var(--t-glow)" },
                { label: "Events", value: loading ? "—" : totalEvents.toLocaleString(), icon: Code, color: "#f59e0b" },
              ].map((s) => (
                <div
                  key={s.label}
                  className="rounded-xl p-4 flex items-center gap-3"
                  style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
                >
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: "var(--t-well-bg)" }}>
                    <s.icon className="w-4 h-4" style={{ color: s.color }} />
                  </div>
                  <div>
                    <p className="text-[18px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>{s.value}</p>
                    <p className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>{s.label}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Credits bar */}
            {credits && (
              <div className="rounded-xl p-4" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-3.5 h-3.5" style={{ color: "var(--t-glow)" }} />
                    <span className="text-[11px] font-medium" style={{ color: "var(--t-text-muted)" }}>Credits</span>
                  </div>
                  <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                    {(credits.credits - credits.remaining).toLocaleString()} / {credits.credits.toLocaleString()} used
                  </span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, ((credits.credits - credits.remaining) / credits.credits) * 100)}%`,
                      background: credits.remaining > 0 ? "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))" : "#e53e3e",
                    }}
                  />
                </div>
                {credits.remaining <= 0 && (
                  <Link href="/upgrade" className="text-[10px] mt-1.5 inline-block no-underline" style={{ color: "var(--t-glow)" }}>
                    Upgrade →
                  </Link>
                )}
              </div>
            )}

            {/* OS breakdown from current sessions */}
            {sessions.length > 0 && (() => {
              const osCounts: Record<string, number> = {};
              sessions.forEach((s) => {
                const info = parseUserAgent(s.metadata?.userAgent as string | undefined);
                const os = info.os !== "Unknown" ? info.os : "Other";
                osCounts[os] = (osCounts[os] || 0) + 1;
              });
              const sorted = Object.entries(osCounts).sort((a, b) => b[1] - a[1]);
              const total = sessions.length;
              return (
                <div className="rounded-xl p-4" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
                  <div className="flex items-center gap-2 mb-2.5">
                    <Laptop className="w-3.5 h-3.5" style={{ color: "#22c55e" }} />
                    <span className="text-[11px] font-medium" style={{ color: "var(--t-text-muted)" }}>Platforms</span>
                  </div>
                  <div className="flex gap-3 flex-wrap">
                    {sorted.map(([os, count]) => (
                      <div key={os} className="flex items-center gap-1.5">
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: os === "Windows" ? "#0ea5e9" : os === "macOS" ? "#a855f7" : os === "Linux" ? "#f59e0b" : os === "Android" ? "#22c55e" : os === "iOS" ? "#6366f1" : "var(--t-text-faint)" }} />
                        <span className="text-[11px]" style={{ color: "var(--t-text)" }}>{os}</span>
                        <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>{Math.round((count / total) * 100)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Team */}
          <div
            className="rounded-2xl p-5 flex-1"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[12px] font-medium uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--t-text-muted)" }}>
                <Users className="w-3.5 h-3.5" /> Team ({members.length})
              </h3>
            </div>

            {/* Invite form */}
            <div className="flex gap-2 mb-3">
              <div className="flex-1 flex gap-1.5 relative">
                <input
                  type="text" value={inviteEmail} onChange={(e) => handleInviteInput(e.target.value)}
                  placeholder="GitHub username or email"
                  className="flex-1 px-2.5 py-1.5 rounded-lg text-[12px] outline-none min-w-0"
                  style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                  onKeyDown={(e) => e.key === "Enter" && handleInvite()}
                  onBlur={() => setTimeout(() => setGhResults([]), 200)}
                />
                {/* GitHub search dropdown */}
                {ghResults.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1 rounded-lg overflow-hidden z-10 shadow-lg" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
                    {ghResults.map((u) => (
                      <button
                        key={u.login}
                        onMouseDown={() => selectGhUser(u.login)}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-left transition-colors text-[12px]"
                        style={{ color: "var(--t-text)" }}
                        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; }}
                      >
                        <img src={u.avatar_url} alt="" className="w-5 h-5 rounded-full" />
                        <span className="font-medium">{u.login}</span>
                      </button>
                    ))}
                  </div>
                )}
                <select
                  value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}
                  className="px-2 py-1.5 rounded-lg text-[11px] outline-none"
                  style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)", border: "1px solid var(--t-panel-border)" }}
                >
                  <option value="viewer">Viewer</option>
                  <option value="editor">Editor</option>
                </select>
              </div>
              <button
                onClick={handleInvite} disabled={inviting}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors disabled:opacity-50"
                style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
              >
                <UserPlus className="w-3 h-3" /> Invite
              </button>
            </div>
            {inviteError && <p className="text-[11px] mb-2" style={{ color: "#e53e3e" }}>{inviteError}</p>}

            {/* Members list */}
            <div className="space-y-1">
              {members.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-1.5 px-1 rounded-lg" style={{ borderBottom: "1px solid var(--t-separator)" }}>
                  <div className="flex items-center gap-2 min-w-0">
                    <Mail className="w-3 h-3 shrink-0" style={{ color: "var(--t-text-faint)" }} />
                    <span className="text-[12px] truncate" style={{ color: "var(--t-text)" }}>
                      {m.github_login ? `@${m.github_login}` : m.email}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded font-medium" style={{ color: "var(--t-badge-text)", backgroundColor: "var(--t-badge-bg)" }}>
                      {m.role}
                    </span>
                    {!m.accepted_at && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ color: "#f59e0b", backgroundColor: "rgba(245,158,11,0.1)" }}>
                        pending
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => handleRemove(m.email)}
                    className="w-5 h-5 rounded flex items-center justify-center shrink-0 transition-colors"
                    style={{ color: "var(--t-text-faint)" }}
                    onMouseEnter={(e) => { e.currentTarget.style.color = "#e53e3e"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.color = "var(--t-text-faint)"; }}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
              {members.length === 0 && (
                <p className="text-[11px] text-center py-2" style={{ color: "var(--t-text-faint)" }}>
                  No team members yet
                </p>
              )}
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

                      <span className="text-[13px] font-medium shrink-0" style={{ fontFamily: "Roboto Mono", color: "var(--t-text-secondary)" }}>
                        {formatDuration(durationMs)}
                      </span>

                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (confirm("Delete this session?")) {
                            api.deleteSession(session.id).then(() => loadSessions(page));
                          }
                        }}
                        className="w-6 h-6 rounded flex items-center justify-center shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                        style={{ color: "var(--t-text-faint)" }}
                        onMouseEnter={(e) => { e.currentTarget.style.color = "#e53e3e"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.color = "var(--t-text-faint)"; }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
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

      {/* Analytics CTA — animated card */}
      {!loading && (
        <Link
          href={`/projects/${projectId}/analytics`}
          className="group mt-4 shrink-0 relative rounded-2xl p-5 flex items-center justify-between no-underline overflow-hidden transition-all duration-500"
          style={{
            background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
            boxShadow: "0 4px 30px rgba(124,58,237,0.15)",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.boxShadow = "0 8px 50px rgba(124,58,237,0.35)";
            e.currentTarget.style.transform = "translateY(-2px)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.boxShadow = "0 4px 30px rgba(124,58,237,0.15)";
            e.currentTarget.style.transform = "translateY(0)";
          }}
        >
          {/* Animated background pulse */}
          <div className="absolute inset-0 opacity-20" style={{
            background: "radial-gradient(circle at 20% 50%, rgba(255,255,255,0.3) 0%, transparent 50%)",
            animation: "pulse 3s ease-in-out infinite",
          }} />
          <div className="absolute inset-0 opacity-10" style={{
            background: "radial-gradient(circle at 80% 50%, rgba(255,255,255,0.2) 0%, transparent 40%)",
            animation: "pulse 3s ease-in-out infinite 1.5s",
          }} />

          {/* Mini chart bars animation */}
          <div className="relative flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ backgroundColor: "rgba(255,255,255,0.15)", backdropFilter: "blur(8px)" }}>
              <div className="flex items-end gap-[3px]" style={{ height: 24 }}>
                {[40, 65, 50, 80, 55].map((h, i) => (
                  <div
                    key={i}
                    className="w-[3px] rounded-full"
                    style={{
                      backgroundColor: "rgba(255,255,255,0.9)",
                      height: `${h}%`,
                      animation: `barPulse 1.5s ease-in-out infinite ${i * 0.2}s`,
                    }}
                  />
                ))}
              </div>
            </div>
            <div>
              <p className="text-[15px] font-semibold text-white">View Analytics</p>
              <p className="text-[11px] text-white/60">
                {totalSessions > 0 ? `${totalSessions.toLocaleString()} sessions · ${totalEvents.toLocaleString()} events` : "Geo · Devices · Bounce rate · More"}
              </p>
            </div>
          </div>

          {/* Arrow */}
          <div className="relative flex items-center gap-1 text-white/70 group-hover:text-white transition-colors">
            <span className="text-[12px] font-medium opacity-0 group-hover:opacity-100 transition-opacity">Explore</span>
            <ChevronRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
          </div>
        </Link>
      )}

      <style jsx>{`
        @keyframes barPulse {
          0%, 100% { transform: scaleY(1); }
          50% { transform: scaleY(0.6); }
        }
      `}</style>
    </div>
  );
}
