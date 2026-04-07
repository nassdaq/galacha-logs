"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import {
  ArrowLeft,
  Monitor,
  Smartphone,
  Tablet,
  Globe2,
  Clock,
  Users,
  BarChart3,
  Search,
  Chrome,
  TrendingUp,
  MapPin,
  Link as LinkIcon,
  User,
} from "lucide-react";

// Types
interface SessionStats {
  total_sessions: number;
  total_events: number;
  avg_duration_ms: number | null;
  avg_events_per_session: number | null;
  unique_visitors: number;
  identified_users: number;
}

interface DeviceBreakdown {
  devices: Array<{ device_type: string | null; count: number; percentage: number }>;
  browsers: Array<{ browser: string | null; count: number; percentage: number }>;
  operating_systems: Array<{ os: string | null; count: number; percentage: number }>;
}

interface TimePatterns {
  by_hour: Array<{ hour: number; count: number }>;
  by_day: Array<{ day: string; count: number }>;
}

interface GeoPoint {
  country: string | null;
  country_code: string | null;
  city: string | null;
  count: number;
  percentage: number;
}

interface TopPages {
  top_pages: Array<{ url: string | null; views: number; avg_duration_ms: number | null }>;
  top_referrers: Array<{ referrer: string | null; count: number; percentage: number }>;
}

interface RecentUser {
  user_identifier: string | null;
  session_count: number;
  total_events: number;
  last_seen: string;
  country: string | null;
}

interface SearchResult {
  id: string;
  visitor_id: string;
  user_identifier: string | null;
  start_time: string;
  total_events: number;
  url: string | null;
  country: string | null;
  city: string | null;
}

// Helpers
function formatDuration(ms: number | null): string {
  if (!ms) return "-";
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

function formatUrl(url: string | null): string {
  if (!url) return "-";
  try {
    const u = new URL(url);
    return u.pathname.length > 30 ? u.pathname.slice(0, 30) + "..." : u.pathname;
  } catch {
    return url.length > 30 ? url.slice(0, 30) + "..." : url;
  }
}

function getFlag(code: string | null): string {
  if (!code || code.length !== 2) return "";
  const codePoints = code.toUpperCase().split("").map((c) => 127397 + c.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

function formatTimeAgo(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
}

export default function InsightsPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(7);
  const [stats, setStats] = useState<SessionStats | null>(null);
  const [devices, setDevices] = useState<DeviceBreakdown | null>(null);
  const [time, setTime] = useState<TimePatterns | null>(null);
  const [geo, setGeo] = useState<GeoPoint[]>([]);
  const [pages, setPages] = useState<TopPages | null>(null);
  const [users, setUsers] = useState<RecentUser[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [statsData, devicesData, timeData, geoData, pagesData, usersData] = await Promise.all([
        api.getSessionStats(projectId, days).catch(() => null),
        api.getDeviceBreakdown(projectId, days).catch(() => null),
        api.getTimePatterns(projectId, days).catch(() => null),
        api.getGeoDistribution(projectId, days).catch(() => []),
        api.getTopPages(projectId, days).catch(() => null),
        api.getRecentUsers(projectId, days).catch(() => []),
      ]);

      setStats(statsData);
      setDevices(devicesData);
      setTime(timeData);
      setGeo(geoData);
      setPages(pagesData);
      setUsers(usersData);
    } finally {
      setLoading(false);
    }
  }, [projectId, days]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      const results = await api.searchSessions(projectId, searchQuery, 20);
      setSearchResults(results);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const maxHourCount = time ? Math.max(...time.by_hour.map((h) => h.count), 1) : 1;

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0 overflow-y-auto">
      {/* Header */}
      <div className="mb-6 shrink-0">
        <Link
          href={`/projects/${projectId}`}
          className="inline-flex items-center gap-1.5 text-[12px] font-medium mb-2 transition-colors"
          style={{ color: "var(--t-text-muted)" }}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Project
        </Link>
        <div className="flex items-center justify-between">
          <h1 className="text-[22px] font-semibold tracking-tight" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
            Insights
          </h1>
          <div className="flex items-center gap-3">
            {/* Time range selector */}
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="px-3 py-1.5 rounded-lg text-[12px] outline-none"
              style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--t-text-faint)" }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                placeholder="Search users, pages, locations..."
                className="pl-9 pr-4 py-2 rounded-lg text-[13px] w-72 outline-none"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Search Results */}
      {searchResults.length > 0 && (
        <div className="mb-6 rounded-xl p-4" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
              Search Results ({searchResults.length})
            </h3>
            <button
              onClick={() => setSearchResults([])}
              className="text-[11px] px-2 py-1 rounded"
              style={{ color: "var(--t-text-faint)" }}
            >
              Clear
            </button>
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {searchResults.map((r) => (
              <Link
                key={r.id}
                href={`/sessions/${r.id}`}
                className="flex items-center justify-between p-3 rounded-lg transition-colors"
                style={{ backgroundColor: "var(--t-well-bg)" }}
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--t-panel-bg)" }}>
                    <User className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
                  </div>
                  <div>
                    <p className="text-[13px] font-medium" style={{ color: "var(--t-text)" }}>
                      {r.user_identifier || r.visitor_id.slice(0, 8)}
                    </p>
                    <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                      {r.city && r.country ? `${r.city}, ${r.country}` : r.country || "Unknown"} · {r.total_events} events
                    </p>
                  </div>
                </div>
                <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{formatTimeAgo(r.start_time)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl p-5 animate-pulse h-28" style={{ backgroundColor: "var(--t-panel-bg)" }} />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Stats Overview */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: "Sessions", value: stats?.total_sessions || 0, icon: BarChart3, color: "var(--t-glow)" },
              { label: "Events", value: stats?.total_events || 0, icon: TrendingUp, color: "#f59e0b" },
              { label: "Unique Visitors", value: stats?.unique_visitors || 0, icon: Users, color: "#3b82f6" },
              { label: "Identified Users", value: stats?.identified_users || 0, icon: User, color: "#22c55e" },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-xl p-4"
                style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
              >
                <div className="flex items-center gap-2 mb-2">
                  <s.icon className="w-4 h-4" style={{ color: s.color }} />
                  <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                    {s.label}
                  </span>
                </div>
                <p className="text-[28px] font-bold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                  {s.value.toLocaleString()}
                </p>
              </div>
            ))}
          </div>

          {/* Avg Duration & Events */}
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-xl p-4" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-2">
                <Clock className="w-4 h-4" style={{ color: "#8b5cf6" }} />
                <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Avg Session Duration
                </span>
              </div>
              <p className="text-[24px] font-bold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                {formatDuration(stats?.avg_duration_ms || null)}
              </p>
            </div>
            <div className="rounded-xl p-4" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-2">
                <BarChart3 className="w-4 h-4" style={{ color: "#f59e0b" }} />
                <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Avg Events/Session
                </span>
              </div>
              <p className="text-[24px] font-bold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                {stats?.avg_events_per_session?.toFixed(1) || "-"}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Devices */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Monitor className="w-4 h-4" style={{ color: "#3b82f6" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Devices
                </h3>
              </div>
              {devices && devices.devices.length > 0 ? (
                <div className="space-y-3">
                  {devices.devices.map((d) => (
                    <div key={d.device_type} className="flex items-center gap-3">
                      {d.device_type === "Mobile" ? (
                        <Smartphone className="w-4 h-4" style={{ color: "var(--t-text-muted)" }} />
                      ) : d.device_type === "Tablet" ? (
                        <Tablet className="w-4 h-4" style={{ color: "var(--t-text-muted)" }} />
                      ) : (
                        <Monitor className="w-4 h-4" style={{ color: "var(--t-text-muted)" }} />
                      )}
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[13px]" style={{ color: "var(--t-text)" }}>{d.device_type}</span>
                          <span className="text-[12px] font-medium" style={{ color: "var(--t-text)" }}>
                            {d.percentage.toFixed(1)}%
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${d.percentage}%`, backgroundColor: "#3b82f6" }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-6" style={{ color: "var(--t-text-faint)" }}>No data yet</p>
              )}
            </div>

            {/* Browsers */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Chrome className="w-4 h-4" style={{ color: "#22c55e" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Browsers
                </h3>
              </div>
              {devices && devices.browsers.length > 0 ? (
                <div className="space-y-2">
                  {devices.browsers.slice(0, 5).map((b) => (
                    <div key={b.browser} className="flex items-center justify-between p-2 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <span className="text-[13px]" style={{ color: "var(--t-text)" }}>{b.browser}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>{b.count}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded" style={{ backgroundColor: "rgba(34,197,94,0.1)", color: "#22c55e" }}>
                          {b.percentage.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-6" style={{ color: "var(--t-text-faint)" }}>No data yet</p>
              )}
            </div>

            {/* OS */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Monitor className="w-4 h-4" style={{ color: "#8b5cf6" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Operating Systems
                </h3>
              </div>
              {devices && devices.operating_systems.length > 0 ? (
                <div className="space-y-2">
                  {devices.operating_systems.map((o) => (
                    <div key={o.os} className="flex items-center justify-between p-2 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <span className="text-[13px]" style={{ color: "var(--t-text)" }}>{o.os}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>{o.count}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded" style={{ backgroundColor: "rgba(139,92,246,0.1)", color: "#8b5cf6" }}>
                          {o.percentage.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-6" style={{ color: "var(--t-text-faint)" }}>No data yet</p>
              )}
            </div>

            {/* Geo */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Globe2 className="w-4 h-4" style={{ color: "#ef4444" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Top Locations
                </h3>
              </div>
              {geo.length > 0 ? (
                <div className="space-y-2">
                  {geo.slice(0, 5).map((g, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{getFlag(g.country_code)}</span>
                        <span className="text-[13px]" style={{ color: "var(--t-text)" }}>
                          {g.city ? `${g.city}, ${g.country}` : g.country || "Unknown"}
                        </span>
                      </div>
                      <span className="text-[11px] px-2 py-0.5 rounded" style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444" }}>
                        {g.percentage.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-6" style={{ color: "var(--t-text-faint)" }}>No data yet</p>
              )}
            </div>
          </div>

          {/* Time Patterns - Activity by Hour */}
          {time && time.by_hour.length > 0 && (
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Clock className="w-4 h-4" style={{ color: "#f59e0b" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Activity by Hour
                </h3>
              </div>
              <div className="flex items-end gap-1 h-32">
                {Array.from({ length: 24 }, (_, i) => {
                  const hourData = time.by_hour.find((h) => h.hour === i);
                  const count = hourData?.count || 0;
                  const height = maxHourCount > 0 ? (count / maxHourCount) * 100 : 0;
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1">
                      <div
                        className="w-full rounded-t transition-all"
                        style={{
                          height: `${height}%`,
                          minHeight: count > 0 ? 4 : 0,
                          background: "linear-gradient(180deg, #f59e0b, #ea580c)",
                        }}
                        title={`${i}:00 - ${count} sessions`}
                      />
                      {i % 4 === 0 && (
                        <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{i}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Top Pages */}
          {pages && pages.top_pages.length > 0 && (
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <LinkIcon className="w-4 h-4" style={{ color: "#3b82f6" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Top Pages
                </h3>
              </div>
              <div className="space-y-2">
                {pages.top_pages.slice(0, 8).map((p, i) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                    <span className="text-[13px] font-mono" style={{ color: "var(--t-text)" }}>{formatUrl(p.url)}</span>
                    <div className="flex items-center gap-4">
                      <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>{p.views} views</span>
                      <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>
                        avg {formatDuration(p.avg_duration_ms)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Users */}
          {users.length > 0 && (
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Users className="w-4 h-4" style={{ color: "#22c55e" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Recent Identified Users
                </h3>
              </div>
              <div className="space-y-2">
                {users.slice(0, 8).map((u, i) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full flex items-center justify-center" style={{ backgroundColor: "var(--t-panel-bg)" }}>
                        <User className="w-4 h-4" style={{ color: "#22c55e" }} />
                      </div>
                      <div>
                        <p className="text-[13px] font-medium" style={{ color: "var(--t-text)" }}>{u.user_identifier}</p>
                        <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                          {u.session_count} sessions · {u.total_events} events
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{formatTimeAgo(u.last_seen)}</p>
                      {u.country && (
                        <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                          <MapPin className="w-3 h-3 inline mr-1" />{u.country}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
