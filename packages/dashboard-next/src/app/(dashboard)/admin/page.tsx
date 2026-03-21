"use client";

import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import type { AdminStats } from "@/lib/types";
import { countryNameToFlag, codeToFlag } from "@/lib/geo";
import {
  Users,
  FolderOpen,
  Play,
  Zap,
  HardDrive,
  AlertTriangle,
  ShieldAlert,
  Coins,
} from "lucide-react";

/* ─── Helpers ─── */

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const montserrat: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const notoSerif: React.CSSProperties = { fontFamily: "'Noto Serif JP', serif" };

const glassCard: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
  backdropFilter: "blur(12px)",
};

/* ─── Skeleton helpers ─── */

function Skeleton({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={`animate-pulse rounded ${className}`}
      style={{ backgroundColor: "var(--t-skeleton)", ...style }}
    />
  );
}

function StatSkeleton() {
  return (
    <div className="rounded-2xl p-5" style={glassCard}>
      <div className="flex items-center gap-3 mb-3">
        <Skeleton className="w-10 h-10 rounded-xl" />
        <Skeleton className="h-3 w-20 rounded" />
      </div>
      <Skeleton className="h-8 w-24 rounded mb-1" />
      <Skeleton className="h-3 w-16 rounded" />
    </div>
  );
}

/* ─── SVG Charts (inline) ─── */

function SessionsBarChart({ data }: { data: AdminStats["sessions_per_day"] }) {
  const maxCount = Math.max(...data.map((d) => d.count), 1);
  const barWidth = 100 / data.length;
  const chartH = 160;
  const chartW = 600;

  return (
    <svg viewBox={`0 0 ${chartW} ${chartH + 28}`} className="w-full" preserveAspectRatio="none">
      <defs>
        <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--t-gradient-from)" stopOpacity="0.9" />
          <stop offset="100%" stopColor="var(--t-gradient-to)" stopOpacity="0.6" />
        </linearGradient>
      </defs>
      {data.map((d, i) => {
        const h = (d.count / maxCount) * chartH;
        const x = i * (chartW / data.length) + 1;
        const w = chartW / data.length - 2;
        return (
          <g key={i}>
            <rect
              x={x}
              y={chartH - h}
              width={Math.max(w, 1)}
              height={h}
              rx={2}
              fill="url(#barGrad)"
              className="transition-all duration-300"
            />
            {/* x-axis label every 5th day */}
            {i % 5 === 0 && (
              <text
                x={x + w / 2}
                y={chartH + 14}
                textAnchor="middle"
                fontSize="9"
                fill="var(--t-text-faint)"
              >
                {shortDate(d.date)}
              </text>
            )}
          </g>
        );
      })}
      {/* baseline */}
      <line x1="0" y1={chartH} x2={chartW} y2={chartH} stroke="var(--t-separator)" strokeWidth="1" />
    </svg>
  );
}

function DonutChart({ data }: { data: AdminStats["device_breakdown"] }) {
  const total = data.reduce((s, d) => s + d.count, 0) || 1;
  const colors = ["#a855f7", "#3b82f6", "#22c55e", "#f59e0b", "#ef4444"];
  const size = 120;
  const stroke = 20;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;

  return (
    <div className="flex items-center gap-6">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {data.map((d, i) => {
          const pct = d.count / total;
          const dashLen = pct * circumference;
          const dashOff = -offset;
          offset += dashLen;
          return (
            <circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={colors[i % colors.length]}
              strokeWidth={stroke}
              strokeDasharray={`${dashLen} ${circumference - dashLen}`}
              strokeDashoffset={dashOff}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              className="transition-all duration-500"
            />
          );
        })}
        <text
          x={size / 2}
          y={size / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="16"
          fontWeight="700"
          fill="var(--t-text)"
          style={montserrat}
        >
          {total.toLocaleString()}
        </text>
      </svg>
      <div className="flex flex-col gap-2">
        {data.map((d, i) => (
          <div key={i} className="flex items-center gap-2 text-[12px]">
            <div
              className="w-3 h-3 rounded-sm shrink-0"
              style={{ backgroundColor: colors[i % colors.length] }}
            />
            <span style={{ color: "var(--t-text-muted)" }}>{d.device_type}</span>
            <span style={{ ...montserrat, color: "var(--t-text)" }}>{d.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Main Page ─── */

export default function AdminPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    api
      .getAdminStats()
      .then((data) => {
        setStats(data);
        setLoading(false);
        requestAnimationFrame(() => setVisible(true));
      })
      .catch((err: Error) => {
        const msg = err.message || "";
        if (msg.includes("401") || msg.includes("403") || msg.includes("Unauthorized")) {
          setError("admin_denied");
        } else {
          setError(msg);
        }
        setLoading(false);
      });
  }, []);

  const geoMax = useMemo(
    () => (stats ? Math.max(...stats.geo_breakdown.map((g) => g.count), 1) : 1),
    [stats],
  );

  /* ── Error: access denied ── */
  if (error === "admin_denied") {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center">
          <ShieldAlert className="w-14 h-14 mx-auto mb-4" style={{ color: "var(--t-text-faint)" }} />
          <h2 className="text-lg font-semibold mb-1" style={{ color: "var(--t-text)" }}>
            Admin access required
          </h2>
          <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>
            You do not have permission to view this page.
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center">
          <AlertTriangle className="w-14 h-14 mx-auto mb-4" style={{ color: "#ef4444" }} />
          <h2 className="text-lg font-semibold mb-1" style={{ color: "var(--t-text)" }}>
            Failed to load admin data
          </h2>
          <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>{error}</p>
        </div>
      </div>
    );
  }

  const statItems = stats
    ? [
        {
          label: "Total Users",
          value: formatNumber(stats.users.total),
          sub: `+${stats.users.this_month} this month`,
          icon: Users,
          color: "#a855f7",
          bg: "rgba(168,85,247,0.12)",
        },
        {
          label: "Total Projects",
          value: formatNumber(stats.projects.total),
          sub: `+${stats.projects.this_month} this month`,
          icon: FolderOpen,
          color: "#3b82f6",
          bg: "rgba(59,130,246,0.12)",
        },
        {
          label: "Total Sessions",
          value: formatNumber(stats.sessions.total),
          sub: `${stats.sessions.today} today`,
          icon: Play,
          color: "#22c55e",
          bg: "rgba(34,197,94,0.12)",
        },
        {
          label: "Total Events",
          value: formatNumber(stats.sessions.total_events),
          sub: `${formatNumber(stats.sessions.this_week)} this week`,
          icon: Zap,
          color: "#f59e0b",
          bg: "rgba(245,158,11,0.12)",
        },
        {
          label: "Storage Used",
          value: formatBytes(stats.storage.total_compressed_bytes),
          sub: `${formatNumber(stats.storage.total_segments)} segments`,
          icon: HardDrive,
          color: "#ef4444",
          bg: "rgba(239,68,68,0.12)",
        },
      ]
    : [];

  return (
    <div
      className="flex flex-col flex-1 min-h-0 pb-8"
      style={{
        opacity: loading ? 1 : visible ? 1 : 0,
        transform: loading ? "none" : visible ? "translateY(0)" : "translateY(12px)",
        transition: "opacity 0.5s ease, transform 0.5s ease",
      }}
    >
      {/* ═══ Header ═══ */}
      <div className="flex items-center gap-4 mb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1
              className="text-2xl md:text-3xl font-bold"
              style={{ ...notoSerif, color: "var(--t-text)" }}
            >
              管理者
            </h1>
            <span
              className="text-[10px] font-bold tracking-widest uppercase px-2.5 py-1 rounded-full"
              style={{
                background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                color: "#fff",
              }}
            >
              ADMIN
            </span>
          </div>
          <p className="text-[13px] mt-0.5" style={{ color: "var(--t-text-muted)" }}>
            System Administration
          </p>
        </div>
      </div>

      {/* ═══ Stats Grid ═══ */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4 mb-6">
        {loading
          ? Array.from({ length: 5 }).map((_, i) => <StatSkeleton key={i} />)
          : statItems.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-2xl p-4 md:p-5 transition-all duration-200"
                  style={glassCard}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = item.color;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = "var(--t-panel-border)";
                  }}
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: item.bg }}
                    >
                      <Icon className="w-[18px] h-[18px]" style={{ color: item.color }} />
                    </div>
                    <span
                      className="text-[11px] font-medium uppercase tracking-wider"
                      style={{ color: "var(--t-text-muted)" }}
                    >
                      {item.label}
                    </span>
                  </div>
                  <p
                    className="text-2xl md:text-3xl font-bold"
                    style={{ ...montserrat, color: "var(--t-text)" }}
                  >
                    {item.value}
                  </p>
                  <p className="text-[11px] mt-1" style={{ color: "var(--t-text-faint)" }}>
                    {item.sub}
                  </p>
                </div>
              );
            })}
      </div>

      {/* ═══ Two-column body ═══ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5 flex-1 min-h-0">
        {/* ── Left column ── */}
        <div className="lg:col-span-7 flex flex-col gap-4 md:gap-5 min-h-0">
          {/* Sessions Trend */}
          <div className="rounded-2xl p-5" style={glassCard}>
            <h3
              className="text-base font-semibold mb-1"
              style={{ ...notoSerif, color: "var(--t-text)" }}
            >
              セッション推移
            </h3>
            <p className="text-[11px] mb-4" style={{ color: "var(--t-text-faint)" }}>
              Session Trend (last 30 days)
            </p>
            {loading ? (
              <Skeleton className="w-full rounded-lg" style={{ height: 188 }} />
            ) : stats ? (
              <SessionsBarChart data={stats.sessions_per_day} />
            ) : null}
          </div>

          {/* Top Projects */}
          <div className="rounded-2xl p-5 flex-1 min-h-0" style={glassCard}>
            <h3
              className="text-base font-semibold mb-4"
              style={{ ...notoSerif, color: "var(--t-text)" }}
            >
              トッププロジェクト
            </h3>
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <Skeleton className="w-7 h-7 rounded-lg" />
                    <Skeleton className="h-3 flex-1 rounded" />
                    <Skeleton className="h-3 w-16 rounded" />
                  </div>
                ))}
              </div>
            ) : stats ? (
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <thead>
                    <tr style={{ color: "var(--t-text-faint)" }}>
                      <th className="text-left pb-3 font-medium">#</th>
                      <th className="text-left pb-3 font-medium">Project</th>
                      <th className="text-left pb-3 font-medium hidden md:table-cell">Owner</th>
                      <th className="text-right pb-3 font-medium">Sessions</th>
                      <th className="text-right pb-3 font-medium">Events</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.top_projects.map((p, i) => (
                      <tr
                        key={i}
                        className="transition-colors duration-150"
                        style={{ borderBottom: "1px solid var(--t-separator)" }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = "var(--t-hover)";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = "transparent";
                        }}
                      >
                        <td className="py-2.5">
                          <span
                            className="inline-flex items-center justify-center w-6 h-6 rounded-md text-[10px] font-bold"
                            style={{
                              background:
                                "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                              color: "#fff",
                              ...montserrat,
                            }}
                          >
                            {i + 1}
                          </span>
                        </td>
                        <td className="py-2.5 font-medium" style={{ color: "var(--t-text)" }}>
                          {p.name}
                        </td>
                        <td
                          className="py-2.5 hidden md:table-cell"
                          style={{ color: "var(--t-text-muted)" }}
                        >
                          {p.owner_email}
                        </td>
                        <td
                          className="py-2.5 text-right"
                          style={{ ...montserrat, color: "var(--t-text)" }}
                        >
                          {p.session_count.toLocaleString()}
                        </td>
                        <td
                          className="py-2.5 text-right"
                          style={{ ...montserrat, color: "var(--t-text-muted)" }}
                        >
                          {p.event_count.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </div>

        {/* ── Right column ── */}
        <div className="lg:col-span-5 flex flex-col gap-4 md:gap-5 min-h-0">
          {/* Geographic Distribution */}
          <div className="rounded-2xl p-5" style={glassCard}>
            <h3
              className="text-base font-semibold mb-1"
              style={{ ...notoSerif, color: "var(--t-text)" }}
            >
              地理分布
            </h3>
            <p className="text-[11px] mb-4" style={{ color: "var(--t-text-faint)" }}>
              Geographic Distribution
            </p>
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-6 w-full rounded" />
                ))}
              </div>
            ) : stats ? (
              <div className="space-y-2.5">
                {stats.geo_breakdown.map((g, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span
                      className="text-[12px] w-32 shrink-0 truncate"
                      style={{ color: "var(--t-text)" }}
                    >
                      {g.country_code ? codeToFlag(g.country_code) : countryNameToFlag(g.country)} {g.country}
                    </span>
                    <div
                      className="flex-1 h-5 rounded-full overflow-hidden"
                      style={{ backgroundColor: "var(--t-well-bg)" }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${(g.count / geoMax) * 100}%`,
                          background:
                            "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))",
                          minWidth: "4px",
                        }}
                      />
                    </div>
                    <span
                      className="text-[11px] w-10 text-right shrink-0"
                      style={{ ...montserrat, color: "var(--t-text-muted)" }}
                    >
                      {g.count}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Device Breakdown */}
          <div className="rounded-2xl p-5" style={glassCard}>
            <h3
              className="text-base font-semibold mb-4"
              style={{ ...notoSerif, color: "var(--t-text)" }}
            >
              デバイス
            </h3>
            {loading ? (
              <div className="flex items-center gap-6">
                <Skeleton className="w-[120px] h-[120px] rounded-full" />
                <div className="space-y-2">
                  <Skeleton className="h-3 w-24 rounded" />
                  <Skeleton className="h-3 w-20 rounded" />
                  <Skeleton className="h-3 w-16 rounded" />
                </div>
              </div>
            ) : stats ? (
              <DonutChart data={stats.device_breakdown} />
            ) : null}
          </div>

          {/* Recent Users */}
          <div className="rounded-2xl p-5 flex-1 min-h-0 flex flex-col" style={glassCard}>
            <h3
              className="text-base font-semibold mb-4 shrink-0"
              style={{ ...notoSerif, color: "var(--t-text)" }}
            >
              新規ユーザー
            </h3>
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <Skeleton className="w-11 h-11 rounded-full" />
                    <div className="flex-1">
                      <Skeleton className="h-3 w-32 rounded mb-1" />
                      <Skeleton className="h-2.5 w-20 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : stats ? (
              <div className="overflow-y-auto flex-1 min-h-0 -mr-2 pr-2 space-y-1">
                {stats.recent_users.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center gap-3 py-2.5 px-2 rounded-lg transition-colors duration-150"
                    style={{ borderBottom: "1px solid var(--t-separator)" }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = "var(--t-hover)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                  >
                    {/* Avatar */}
                    {u.avatar_url ? (
                      <img
                        src={u.avatar_url}
                        alt={u.display_name || u.email}
                        className="w-11 h-11 rounded-full shrink-0 object-cover"
                        style={{ border: "2px solid var(--t-glow)", boxShadow: "0 0 12px rgba(167,139,250,0.15)" }}
                      />
                    ) : (
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 text-[14px] font-bold"
                        style={{
                          background:
                            "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                          color: "#fff",
                          boxShadow: "0 0 12px rgba(167,139,250,0.15)",
                        }}
                      >
                        {(u.display_name || u.email).charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p
                          className="text-[12px] font-medium truncate"
                          style={{ color: "var(--t-text)" }}
                        >
                          {u.display_name || u.email}
                        </p>
                        <span
                          className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: "var(--t-badge-bg)",
                            color: "var(--t-badge-text)",
                          }}
                        >
                          {u.plan}
                        </span>
                      </div>
                      <p className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>
                        {u.email} &middot; {formatDate(u.created_at)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[11px]" style={{ ...montserrat, color: "var(--t-text-muted)" }}>
                        {u.project_count}P &middot; {u.session_count}S
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* ═══ Credits Footer ═══ */}
      <div className="mt-5 rounded-2xl p-4 md:p-5" style={glassCard}>
        <div className="flex items-center gap-3 flex-wrap">
          <Coins className="w-5 h-5 shrink-0" style={{ color: "#f59e0b" }} />
          <span className="text-[13px] font-medium" style={{ color: "var(--t-text)" }}>
            Credits
          </span>
          {loading ? (
            <Skeleton className="h-4 w-40 rounded" />
          ) : stats ? (
            <>
              <span className="text-[13px]" style={{ ...montserrat, color: "var(--t-text-muted)" }}>
                {stats.credits.total_used.toLocaleString()} total used
              </span>
              {stats.credits.users_at_limit > 0 && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full"
                  style={{ backgroundColor: "rgba(239,68,68,0.15)", color: "#ef4444" }}
                >
                  <AlertTriangle className="w-3 h-3" />
                  {stats.credits.users_at_limit} user{stats.credits.users_at_limit > 1 ? "s" : ""} at
                  limit
                </span>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
