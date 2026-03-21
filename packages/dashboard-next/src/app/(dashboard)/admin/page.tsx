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
} from "lucide-react";

/* ─── Helpers ─── */

function fmtBytes(b: number): string {
  if (b === 0) return "0 B";
  const k = 1024, s = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(b) / Math.log(k));
  return `${(b / Math.pow(k, i)).toFixed(1)} ${s[i]}`;
}

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };

const card: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
};

/* ─── Skeleton ─── */

function Sk({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`animate-pulse rounded ${className}`} style={{ backgroundColor: "var(--t-skeleton)", ...style }} />;
}

/* ─── Charts ─── */

function BarChart({ data }: { data: AdminStats["sessions_per_day"] }) {
  const max = Math.max(...data.map((d) => d.count), 1);
  const W = 600, H = 120;
  return (
    <svg viewBox={`0 0 ${W} ${H + 20}`} className="w-full" preserveAspectRatio="none">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--t-gradient-from)" stopOpacity="0.9" />
          <stop offset="100%" stopColor="var(--t-gradient-to)" stopOpacity="0.5" />
        </linearGradient>
      </defs>
      {data.map((d, i) => {
        const h = (d.count / max) * H;
        const x = i * (W / data.length) + 1;
        const w = W / data.length - 2;
        return (
          <g key={i}>
            <rect x={x} y={H - h} width={Math.max(w, 1)} height={h} rx={2} fill="url(#bg)" />
            {i % 7 === 0 && (
              <text x={x + w / 2} y={H + 12} textAnchor="middle" fontSize="8" fill="var(--t-text-faint)">
                {shortDate(d.date)}
              </text>
            )}
          </g>
        );
      })}
      <line x1="0" y1={H} x2={W} y2={H} stroke="var(--t-separator)" strokeWidth="1" />
    </svg>
  );
}

function Donut({ data }: { data: AdminStats["device_breakdown"] }) {
  const total = data.reduce((s, d) => s + d.count, 0) || 1;
  const colors = ["#a855f7", "#3b82f6", "#22c55e", "#f59e0b"];
  const r = 36, sw = 10, sz = (r + sw) * 2;
  const circ = 2 * Math.PI * r;
  let off = 0;
  return (
    <div className="flex items-center gap-4">
      <svg width={sz} height={sz} viewBox={`0 0 ${sz} ${sz}`} className="shrink-0">
        {data.map((d, i) => {
          const len = (d.count / total) * circ;
          const o = -off; off += len;
          return <circle key={i} cx={sz/2} cy={sz/2} r={r} fill="none" stroke={colors[i%colors.length]} strokeWidth={sw} strokeDasharray={`${len} ${circ-len}`} strokeDashoffset={o} transform={`rotate(-90 ${sz/2} ${sz/2})`} />;
        })}
        <text x={sz/2} y={sz/2} textAnchor="middle" dominantBaseline="central" fontSize="13" fontWeight="700" fill="var(--t-text)" style={mono}>{total}</text>
      </svg>
      <div className="flex flex-col gap-1.5">
        {data.map((d, i) => (
          <div key={i} className="flex items-center gap-1.5 text-[11px]">
            <div className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: colors[i%colors.length] }} />
            <span style={{ color: "var(--t-text-muted)" }}>{d.device_type}</span>
            <span style={{ ...mono, color: "var(--t-text)" }}>{d.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Main ─── */

export default function AdminPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getAdminStats()
      .then((d) => { setStats(d); setLoading(false); })
      .catch((e: Error) => {
        const m = e.message || "";
        setError(m.includes("401") || m.includes("403") || m.includes("Unauthorized") ? "denied" : m);
        setLoading(false);
      });
  }, []);

  const geoMax = useMemo(() => stats ? Math.max(...stats.geo_breakdown.map((g) => g.count), 1) : 1, [stats]);

  if (error === "denied") {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center">
          <ShieldAlert className="w-12 h-12 mx-auto mb-3" style={{ color: "var(--t-text-faint)" }} />
          <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>Admin access required.</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center">
          <AlertTriangle className="w-12 h-12 mx-auto mb-3" style={{ color: "#ef4444" }} />
          <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>{error}</p>
        </div>
      </div>
    );
  }

  const s = stats;

  return (
    <div className="flex flex-col gap-4 pb-20 md:pb-8 animate-fade-in">
      {/* Header — compact */}
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold" style={{ color: "var(--t-text)" }}>Admin</h1>
        <span className="text-[9px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
          管理者
        </span>
        {s && (
          <span className="ml-auto text-[11px]" style={{ color: "var(--t-text-faint)" }}>
            {s.credits.total_used} credits used{s.credits.users_at_limit > 0 ? ` · ${s.credits.users_at_limit} at limit` : ""}
          </span>
        )}
      </div>

      {/* Stats — horizontal scroll on mobile, grid on desktop */}
      <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-1 px-1 md:grid md:grid-cols-5 md:overflow-visible scrollbar-none">
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="shrink-0 w-[140px] md:w-auto rounded-xl p-3.5" style={card}>
              <Sk className="h-3 w-16 rounded mb-2.5" />
              <Sk className="h-6 w-12 rounded mb-1" />
              <Sk className="h-2.5 w-14 rounded" />
            </div>
          ))
        ) : s ? (
          [
            { label: "Users", val: fmtNum(s.users.total), sub: `+${s.users.this_month} mo`, icon: Users, color: "#a855f7" },
            { label: "Projects", val: fmtNum(s.projects.total), sub: `+${s.projects.this_month} mo`, icon: FolderOpen, color: "#3b82f6" },
            { label: "Sessions", val: fmtNum(s.sessions.total), sub: `${s.sessions.today} today`, icon: Play, color: "#22c55e" },
            { label: "Events", val: fmtNum(s.sessions.total_events), sub: `${fmtNum(s.sessions.this_week)} wk`, icon: Zap, color: "#f59e0b" },
            { label: "Storage", val: fmtBytes(s.storage.total_compressed_bytes), sub: `${fmtNum(s.storage.total_segments)} seg`, icon: HardDrive, color: "#ef4444" },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="shrink-0 w-[140px] md:w-auto rounded-xl p-3.5" style={card}>
                <div className="flex items-center gap-2 mb-2">
                  <Icon className="w-3.5 h-3.5" style={{ color: item.color }} />
                  <span className="text-[10px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>{item.label}</span>
                </div>
                <p className="text-xl font-bold" style={{ ...mono, color: "var(--t-text)" }}>{item.val}</p>
                <p className="text-[10px] mt-0.5" style={{ color: "var(--t-text-faint)" }}>{item.sub}</p>
              </div>
            );
          })
        ) : null}
      </div>

      {/* Chart */}
      <div className="rounded-xl p-4" style={card}>
        <div className="flex items-center justify-between mb-3">
          <span className="text-[12px] font-medium" style={{ color: "var(--t-text-muted)" }}>Sessions / 30d</span>
          {s && <span className="text-[11px]" style={{ ...mono, color: "var(--t-text-faint)" }}>{s.sessions.this_month} this month</span>}
        </div>
        {loading ? <Sk className="w-full rounded" style={{ height: 140 }} /> : s ? <BarChart data={s.sessions_per_day} /> : null}
      </div>

      {/* Two-column: Projects + Geo on md+, stacked on mobile */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Projects */}
        <div className="rounded-xl p-4" style={card}>
          <span className="text-[12px] font-medium" style={{ color: "var(--t-text-muted)" }}>Top Projects</span>
          {loading ? (
            <div className="mt-3 space-y-2.5">{Array.from({ length: 3 }).map((_, i) => <Sk key={i} className="h-5 w-full rounded" />)}</div>
          ) : s ? (
            <table className="w-full text-[11px] mt-3">
              <tbody>
                {s.top_projects.map((p, i) => (
                  <tr key={i} style={{ borderBottom: "1px solid var(--t-separator)" }}>
                    <td className="py-2 w-6" style={{ ...mono, color: "var(--t-text-faint)" }}>{i + 1}</td>
                    <td className="py-2 font-medium" style={{ color: "var(--t-text)" }}>{p.name}</td>
                    <td className="py-2 text-right" style={{ ...mono, color: "var(--t-text-muted)" }}>{p.session_count}s</td>
                    <td className="py-2 text-right pl-2" style={{ ...mono, color: "var(--t-text-faint)" }}>{fmtNum(p.event_count)}e</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>

        {/* Geo */}
        <div className="rounded-xl p-4" style={card}>
          <span className="text-[12px] font-medium" style={{ color: "var(--t-text-muted)" }}>Geography</span>
          {loading ? (
            <div className="mt-3 space-y-2.5">{Array.from({ length: 4 }).map((_, i) => <Sk key={i} className="h-4 w-full rounded" />)}</div>
          ) : s ? (
            <div className="mt-3 space-y-2">
              {s.geo_breakdown.map((g, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-[11px] w-28 shrink-0 truncate" style={{ color: "var(--t-text)" }}>
                    {g.country_code ? codeToFlag(g.country_code) : countryNameToFlag(g.country)} {g.country}
                  </span>
                  <div className="flex-1 h-3 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                    <div className="h-full rounded-full" style={{ width: `${(g.count / geoMax) * 100}%`, background: "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))", minWidth: "3px" }} />
                  </div>
                  <span className="text-[10px] w-8 text-right shrink-0" style={{ ...mono, color: "var(--t-text-faint)" }}>{g.count}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* Two-column: Devices + Users */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Devices */}
        <div className="rounded-xl p-4" style={card}>
          <span className="text-[12px] font-medium mb-3 block" style={{ color: "var(--t-text-muted)" }}>Devices</span>
          {loading ? (
            <div className="flex items-center gap-4">
              <Sk className="w-[92px] h-[92px] rounded-full" />
              <div className="space-y-2"><Sk className="h-3 w-20 rounded" /><Sk className="h-3 w-16 rounded" /></div>
            </div>
          ) : s ? <Donut data={s.device_breakdown} /> : null}
        </div>

        {/* Users */}
        <div className="rounded-xl p-4" style={card}>
          <span className="text-[12px] font-medium mb-3 block" style={{ color: "var(--t-text-muted)" }}>Recent Users</span>
          {loading ? (
            <div className="space-y-2.5">{Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex items-center gap-2.5 animate-pulse"><Sk className="w-8 h-8 rounded-full" /><div className="flex-1"><Sk className="h-3 w-28 rounded mb-1" /><Sk className="h-2.5 w-16 rounded" /></div></div>
            ))}</div>
          ) : s ? (
            <div className="space-y-0.5 max-h-[260px] overflow-y-auto">
              {s.recent_users.map((u) => (
                <div key={u.id} className="flex items-center gap-2.5 py-2 px-1 rounded-lg" style={{ borderBottom: "1px solid var(--t-separator)" }}>
                  {u.avatar_url ? (
                    <img src={u.avatar_url} alt="" className="w-8 h-8 rounded-full shrink-0 object-cover" />
                  ) : (
                    <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
                      {(u.display_name || u.email).charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium truncate" style={{ color: "var(--t-text)" }}>{u.display_name || u.email}</span>
                      <span className="text-[8px] font-semibold uppercase px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: "var(--t-badge-bg)", color: "var(--t-badge-text)" }}>{u.plan}</span>
                    </div>
                    <p className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{fmtDate(u.created_at)} · {u.project_count}P · {u.session_count}S</p>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
