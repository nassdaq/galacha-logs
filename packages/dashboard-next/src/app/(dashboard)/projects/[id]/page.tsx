"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { getUser } from "@/lib/auth";
import type { Project, ProjectMember, ProjectPlatform, Session, SessionsResponse } from "@/lib/types";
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
  Search,
  AlertTriangle,
  Trash2,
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

function getSDKSnippet(apiKey: string, platform: ProjectPlatform = 'web'): { snippet: string; label: string } {
  switch (platform) {
    case 'react-native':
      return {
        label: 'React Native',
        snippet: `// Install: npm install @galacha/react-native
import Galacha from '@galacha/react-native';

await Galacha.init({
  projectKey: '${apiKey}',
  // identifier: 'user@email.com',
  // traits: { plan: 'pro' },
});`
      };
    case 'flutter':
      return {
        label: 'Flutter',
        snippet: `// Add to pubspec.yaml: galacha: ^0.1.0
import 'package:galacha/galacha.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Galacha.init(GalachaConfig(
    projectKey: '${apiKey}',
    // identifier: 'user@email.com',
  ));
  runApp(MyApp());
}`
      };
    case 'swift':
      return {
        label: 'Swift',
        snippet: `// Add via SPM:
// .package(url: "https://github.com/galacha/sdk-swift", from: "0.1.0")

import Galacha

// In AppDelegate or @main App:
Galacha.initialize(config: GalachaConfig(
    projectKey: "${apiKey}"
    // identifier: "user@email.com",
    // traits: ["plan": "pro"]
))`
      };
    case 'kotlin':
      return {
        label: 'Kotlin/Android',
        snippet: `// Add to build.gradle:
// implementation("com.galacha:sdk:0.1.0")

import com.galacha.sdk.Galacha
import com.galacha.sdk.GalachaConfig

// In Application.onCreate():
Galacha.initialize(this, GalachaConfig(
    projectKey = "${apiKey}"
    // identifier = "user@email.com",
    // traits = mapOf("plan" to "pro")
))`
      };
    case 'web':
    default:
      return {
        label: 'Web',
        snippet: `<script src="https://sdk.galacha.me/sdk/latest/galacha.umd.js"></script>
<script>
  Galacha.init({
    projectKey: '${apiKey}',
    // identifier: 'user@email.com',  // optional
    // traits: { plan: 'pro' },        // optional
  });
</script>`
      };
  }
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
  const router = useRouter();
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
  const [searchQuery, setSearchQuery] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [errors, setErrors] = useState<Array<{ message: string; count: number; last_seen: string; source: string | null }>>([]);
  const [totalErrors, setTotalErrors] = useState(0);
  const [deleting, setDeleting] = useState(false);

  const loadSessions = useCallback(async (p: number, search?: string) => {
    setSessionsLoading(true);
    try {
      const data: SessionsResponse = await api.getSessions(projectId, p, PAGE_SIZE, search || undefined);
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

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      loadSessions(1, query);
    }, 300);
  };

  useEffect(() => {
    (async () => {
      try {
        const [projData, credData, errData] = await Promise.all([
          api.getProjects(),
          api.getCredits().catch(() => null),
          api.getTopErrors(projectId, 30).catch(() => null),
        ]);
        const found = projData.projects.find((p) => p.id === projectId);
        if (found) setProject(found);
        if (credData) setCredits(credData);
        if (errData) { setErrors(errData.errors); setTotalErrors(errData.total_errors); }
        await loadSessions(1);
      } catch {
        // handled
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId, loadSessions]);

  const handleDeleteProject = async () => {
    if (!confirm("Are you sure you want to delete this project? This will permanently remove all sessions, errors, and analytics data. This cannot be undone.")) return;
    setDeleting(true);
    try {
      await api.deleteProject(projectId);
      router.push("/projects");
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to delete project");
      setDeleting(false);
    }
  };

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

  const currentUser = getUser();
  const isOwner = project ? project.user_id === currentUser?.user_id : true;

  const totalPages = Math.max(1, Math.ceil(totalSessions / PAGE_SIZE));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  const sdkInfo = project ? getSDKSnippet(project.api_key, project.platform) : { snippet: '', label: 'Web' };
  const snippet = sdkInfo.snippet;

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
        <div className="lg:col-span-4 flex flex-col gap-3 min-h-0">
          {/* Installation Instructions — owner only */}
          {isOwner && <div
            className="rounded-xl p-4"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <div className="flex items-center justify-between mb-2">
              <h3
                className="text-[11px] font-medium uppercase tracking-wider flex items-center gap-2"
                style={{ color: "var(--t-text-muted)" }}
              >
                Installation
                <span className="text-[9px] px-1.5 py-0.5 rounded font-medium" style={{ color: "var(--t-badge-text)", backgroundColor: "var(--t-badge-bg)" }}>
                  {sdkInfo.label}
                </span>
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

            {project ? (
              <pre
                className="rounded-lg p-2.5 font-mono text-[10px] leading-relaxed overflow-x-auto"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-secondary)" }}
              >
                {snippet}
              </pre>
            ) : (
              <div className="h-24 rounded-xl animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
            )}
          </div>}

          {/* Stats row + Credits + OS — compact */}
          <div className="rounded-xl p-3" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
            <div className="grid grid-cols-2 gap-2 mb-2">
              {[
                { label: "Sessions", value: loading ? "—" : totalSessions.toLocaleString(), icon: Play, color: "var(--t-glow)" },
                { label: "Events", value: loading ? "—" : totalEvents.toLocaleString(), icon: Code, color: "#f59e0b" },
              ].map((s) => (
                <div key={s.label} className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: "var(--t-well-bg)" }}>
                    <s.icon className="w-3.5 h-3.5" style={{ color: s.color }} />
                  </div>
                  <div>
                    <p className="text-[15px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>{s.value}</p>
                    <p className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{s.label}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Credits bar — owner only */}
            {isOwner && credits && (
              <div className="pt-2" style={{ borderTop: "1px solid var(--t-separator)" }}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-medium" style={{ color: "var(--t-text-muted)" }}>Credits</span>
                  <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>
                    {(credits.credits - credits.remaining).toLocaleString()} / {credits.credits.toLocaleString()}
                  </span>
                </div>
                <div className="h-1 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                  <div className="h-full rounded-full" style={{
                    width: `${Math.min(100, ((credits.credits - credits.remaining) / credits.credits) * 100)}%`,
                    background: credits.remaining > 0 ? "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))" : "#e53e3e",
                  }} />
                </div>
              </div>
            )}

            {/* OS inline */}
            {sessions.length > 0 && (() => {
              const osCounts: Record<string, number> = {};
              sessions.forEach((s) => {
                const info = parseUserAgent(s.metadata?.userAgent as string | undefined);
                const os = info.os !== "Unknown" ? info.os : "Other";
                osCounts[os] = (osCounts[os] || 0) + 1;
              });
              const sorted = Object.entries(osCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
              const total = sessions.length;
              return (
                <div className="flex gap-2.5 flex-wrap pt-2 mt-2" style={{ borderTop: "1px solid var(--t-separator)" }}>
                  {sorted.map(([os, count]) => (
                    <div key={os} className="flex items-center gap-1">
                      <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: os === "Windows" ? "#0ea5e9" : os === "macOS" ? "#a855f7" : os === "Android" ? "#22c55e" : os === "iOS" ? "#6366f1" : "var(--t-text-faint)" }} />
                      <span className="text-[10px]" style={{ color: "var(--t-text)" }}>{os}</span>
                      <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{Math.round((count / total) * 100)}%</span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* Team */}
          <div
            className="rounded-xl p-4 flex-1 flex flex-col min-h-0"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[11px] font-medium uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--t-text-muted)" }}>
                <Users className="w-3 h-3" /> Team ({members.length})
              </h3>
            </div>

            {/* Invite form — owner only */}
            {isOwner && (<><div className="flex gap-2 mb-3">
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
            </>)}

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
                  {isOwner && (
                    <button
                      onClick={() => handleRemove(m.email)}
                      className="w-5 h-5 rounded flex items-center justify-center shrink-0 transition-colors"
                      style={{ color: "var(--t-text-faint)" }}
                      onMouseEnter={(e) => { e.currentTarget.style.color = "#e53e3e"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = "var(--t-text-faint)"; }}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
              {members.length === 0 && (
                <p className="text-[11px] text-center py-2" style={{ color: "var(--t-text-faint)" }}>
                  No team members yet
                </p>
              )}
            </div>
          </div>

          {/* Analytics CTA — compact animated card */}
          {!loading && (
            <Link
              href={`/projects/${projectId}/analytics`}
              className="group relative rounded-xl p-3 flex items-center gap-3 no-underline overflow-hidden transition-all duration-500 shrink-0"
              style={{
                background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                boxShadow: "0 2px 20px rgba(124,58,237,0.15)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.boxShadow = "0 6px 40px rgba(124,58,237,0.35)";
                e.currentTarget.style.transform = "translateY(-1px)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.boxShadow = "0 2px 20px rgba(124,58,237,0.15)";
                e.currentTarget.style.transform = "translateY(0)";
              }}
            >
              <div className="absolute inset-0 opacity-15" style={{
                background: "radial-gradient(circle at 20% 50%, rgba(255,255,255,0.3) 0%, transparent 50%)",
                animation: "pulse 3s ease-in-out infinite",
              }} />
              <div className="relative w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: "rgba(255,255,255,0.15)" }}>
                <div className="flex items-end gap-[2px]" style={{ height: 18 }}>
                  {[40, 65, 50, 80, 55].map((h, i) => (
                    <div
                      key={i}
                      className="w-[2px] rounded-full"
                      style={{
                        backgroundColor: "rgba(255,255,255,0.9)",
                        height: `${h}%`,
                        animation: `barPulse 1.5s ease-in-out infinite ${i * 0.2}s`,
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="relative flex-1">
                <p className="text-[13px] font-semibold text-white">Analytics</p>
                <p className="text-[10px] text-white/50">
                  {totalSessions > 0 ? `${totalSessions.toLocaleString()} sessions` : "Insights & charts"}
                </p>
              </div>
              <ChevronRight className="relative w-4 h-4 text-white/50 group-hover:text-white transition-all group-hover:translate-x-0.5" />
            </Link>
          )}

          {/* Errors */}
          {!loading && (
            <div
              className="rounded-xl p-4 shrink-0"
              style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
            >
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[11px] font-medium uppercase tracking-wider flex items-center gap-1.5" style={{ color: "var(--t-text-muted)" }}>
                  <AlertTriangle className="w-3 h-3" style={{ color: totalErrors > 0 ? "#ef4444" : "var(--t-text-faint)" }} />
                  Errors
                  {totalErrors > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded font-medium" style={{ color: "#ef4444", backgroundColor: "rgba(239,68,68,0.1)" }}>
                      {totalErrors.toLocaleString()}
                    </span>
                  )}
                </h3>
              </div>

              {errors.length === 0 ? (
                <p className="text-[11px] py-2" style={{ color: "var(--t-text-faint)" }}>
                  No errors in the last 30 days
                </p>
              ) : (
                <div className="space-y-2">
                  {errors.slice(0, 5).map((err, i) => (
                    <div key={i} className="rounded-lg p-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <p className="text-[11px] font-medium truncate" style={{ color: "#ef4444" }}>
                        {err.message}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>
                          {err.count}x
                        </span>
                        {err.source && (
                          <span className="text-[10px] truncate" style={{ color: "var(--t-text-faint)" }}>
                            {err.source.replace(/https?:\/\/[^/]+/, '')}
                          </span>
                        )}
                        <span className="text-[9px] ml-auto shrink-0" style={{ color: "var(--t-text-faint)" }}>
                          {formatTimeAgo(err.last_seen)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Delete project — owner only */}
          {!loading && isOwner && (
            <button
              onClick={handleDeleteProject}
              disabled={deleting}
              className="rounded-xl p-3 flex items-center gap-2 text-[12px] font-medium transition-colors shrink-0 disabled:opacity-50"
              style={{ color: "var(--t-text-faint)", border: "1px solid var(--t-panel-border)", backgroundColor: "transparent" }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#ef4444"; e.currentTarget.style.color = "#ef4444"; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--t-panel-border)"; e.currentTarget.style.color = "var(--t-text-faint)"; }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deleting ? "Deleting..." : "Delete Project"}
            </button>
          )}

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
                {totalSessions > 0 && (
                  <span className="ml-2 text-[10px] font-normal" style={{ color: "var(--t-text-faint)" }}>
                    ({totalSessions})
                  </span>
                )}
              </h3>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5" style={{ color: "var(--t-text-faint)" }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  placeholder="Search users, pages..."
                  className="pl-8 pr-3 py-1.5 rounded-lg text-[12px] w-48 outline-none"
                  style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                />
              </div>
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

      <style jsx>{`
        @keyframes barPulse {
          0%, 100% { transform: scaleY(1); }
          50% { transform: scaleY(0.6); }
        }
      `}</style>
    </div>
  );
}
