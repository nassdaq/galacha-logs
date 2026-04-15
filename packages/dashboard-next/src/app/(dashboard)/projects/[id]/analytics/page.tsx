"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import type { ProjectAnalytics } from "@/lib/types";
import { codeToFlag } from "@/lib/geo";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import {
  ArrowLeft, Pulse, UsersThree, Clock, CursorClick,
  TrendDown, Lightning, WifiHigh, Globe, Monitor, DeviceMobile,
  ChartBar, FileText, LinkSimple, Translate, Sun, Moon,
  Warning, Cursor, HardDrives, MapPin, Robot, Sparkle,
} from "@phosphor-icons/react";
import { WorldMap } from "@/components/WorldMap";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = { backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" };

function fmtN(n: number) { if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`; if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`; return n.toLocaleString(); }
function fmtMs(ms: number) { const s = Math.floor(ms / 1000); const m = Math.floor(s / 60); if (m > 0) return `${m}m ${s % 60}s`; return `${s}s`; }
function fmtPct(n: number) { return `${(n * 100).toFixed(1)}%`; }

function Sk({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded ${className}`} style={{ backgroundColor: "var(--t-skeleton)" }} />;
}

/* ── SVG Area Chart with hover tooltip ── */
function SessionsChart({ data }: { data: Array<{ date: string; count: number }> }) {
  const max = Math.max(...data.map(d => d.count), 1);
  const W = 600, H = 90;
  const points = data.map((d, i) => ({ x: (i / (data.length - 1)) * W, y: H - (d.count / max) * H * 0.9 }));
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H }} preserveAspectRatio="none">
      <defs>
        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--t-glow)" stopOpacity=".35" />
          <stop offset="100%" stopColor="var(--t-glow)" stopOpacity=".02" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#areaFill)" />
      <path d={line} fill="none" stroke="var(--t-glow)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="3" fill="var(--t-glow)" opacity="0" className="hover:opacity-100 transition-opacity">
          <title>{data[i].date}: {data[i].count} sessions</title>
        </circle>
      ))}
    </svg>
  );
}

/* ── Horizontal Bar List with hover ── */
function HBars({ items, color = "var(--t-glow)" }: { items: Array<{ name: string; count: number }>; color?: string }) {
  const max = Math.max(...items.map(i => i.count), 1);
  return (
    <div className="space-y-1.5">
      {items.slice(0, 8).map((item) => (
        <div key={item.name} className="flex items-center gap-2 group">
          <span className="text-[11px] w-[80px] truncate shrink-0" style={{ color: "var(--t-text)" }}>{item.name}</span>
          <div className="flex-1 h-[6px] rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
            <div className="h-full rounded-full transition-all duration-500 group-hover:brightness-125" style={{ width: `${(item.count / max) * 100}%`, backgroundColor: color }} />
          </div>
          <span className="text-[10px] w-[32px] text-right shrink-0" style={{ color: "var(--t-text-faint)" }}>{fmtN(item.count)}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Donut Chart with hover ── */
function Donut({ items }: { items: Array<{ name: string; count: number }> }) {
  const total = items.reduce((s, i) => s + i.count, 0) || 1;
  const colors = ["#a78bfa", "#3b82f6", "#22c55e", "#f59e0b", "#ef4444", "#6366f1", "#ec4899"];
  const R = 38, C = 2 * Math.PI * R;
  let offset = 0;

  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 100 100" className="w-[80px] h-[80px] shrink-0">
        {items.map((item, i) => {
          const pct = item.count / total;
          const dash = pct * C;
          const o = offset;
          offset += dash;
          return (
            <circle key={i} cx="50" cy="50" r={R} fill="none" stroke={colors[i % colors.length]} strokeWidth="14"
              strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={-o} transform="rotate(-90 50 50)"
              className="transition-all duration-300 hover:opacity-80" style={{ filter: "drop-shadow(0 0 3px rgba(0,0,0,0.3))" }}>
              <title>{item.name}: {fmtN(item.count)} ({fmtPct(pct)})</title>
            </circle>
          );
        })}
      </svg>
      <div className="space-y-1 min-w-0">
        {items.slice(0, 5).map((item, i) => (
          <div key={item.name} className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: colors[i % colors.length] }} />
            <span className="text-[10px] truncate" style={{ color: "var(--t-text)" }}>{item.name}</span>
            <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>{fmtPct(item.count / total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Peak Hours Chart ── */
function PeakHours({ data }: { data: Array<{ hour: number; count: number }> }) {
  const hours = Array.from({ length: 24 }, (_, h) => {
    const found = data.find(d => d.hour === h);
    return { hour: h, count: found?.count || 0 };
  });
  const max = Math.max(...hours.map(h => h.count), 1);
  return (
    <div className="flex items-end gap-[2px]" style={{ height: 50 }}>
      {hours.map((h) => (
        <div
          key={h.hour}
          className="flex-1 rounded-t-sm transition-all hover:brightness-125"
          style={{
            height: `${Math.max(2, (h.count / max) * 100)}%`,
            backgroundColor: h.count > max * 0.7 ? "var(--t-glow)" : "var(--t-well-bg)",
            opacity: h.count > 0 ? 1 : 0.3,
          }}
          title={`${h.hour}:00 — ${h.count} sessions`}
        />
      ))}
    </div>
  );
}

/* ── Geo List ── */
function GeoList({ items }: { items: Array<{ country: string; country_code: string | null; city: string | null; count: number }> }) {
  const byCountry: Record<string, { code: string | null; count: number }> = {};
  items.forEach(i => {
    const key = i.country;
    if (!byCountry[key]) byCountry[key] = { code: i.country_code, count: 0 };
    byCountry[key].count += i.count;
  });
  const sorted = Object.entries(byCountry).sort((a, b) => b[1].count - a[1].count).slice(0, 8);
  const cMax = Math.max(...sorted.map(s => s[1].count), 1);

  return (
    <div className="space-y-1.5">
      {sorted.map(([country, { code, count }]) => {
        const flag = code ? codeToFlag(code) : "🌍";
        return (
          <div key={country} className="flex items-center gap-2 group">
            <span className="text-[13px] shrink-0">{flag}</span>
            <span className="text-[11px] w-[70px] truncate shrink-0" style={{ color: "var(--t-text)" }}>{country}</span>
            <div className="flex-1 h-[6px] rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
              <div className="h-full rounded-full transition-all duration-500 group-hover:brightness-125" style={{ width: `${(count / cMax) * 100}%`, background: "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))" }} />
            </div>
            <span className="text-[10px] w-[32px] text-right shrink-0" style={{ color: "var(--t-text-faint)" }}>{fmtN(count)}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ── Card wrapper ── */
function Card({ title, icon: Icon, children, className = "" }: { title: string; icon: PhosphorIcon; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl p-4 ${className}`} style={panel}>
      <div className="flex items-center gap-1.5 mb-3">
        <Icon weight="duotone" size={14} style={{ color: "var(--t-glow)" }} />
        <h3 className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>{title}</h3>
      </div>
      {children}
    </div>
  );
}

export default function ProjectAnalyticsPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [data, setData] = useState<ProjectAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);
  const [projectName, setProjectName] = useState("");

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.getProjectAnalytics(projectId, days),
      api.getProjects().then(d => {
        const p = d.projects.find(p => p.id === projectId);
        if (p) setProjectName(p.name);
      }),
    ]).then(([analytics]) => {
      setData(analytics);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [projectId, days]);

  const t = data?.totals;

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0 overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-3 shrink-0">
        <div>
          <Link
            href={`/projects/${projectId}`}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium mb-1 transition-colors no-underline"
            style={{ color: "var(--t-text-muted)" }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "var(--t-glow)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "var(--t-text-muted)"; }}
          >
            <ArrowLeft weight="duotone" size={14} />
            {projectName || "Project"}
          </Link>
          <h1 className="text-[20px] font-semibold tracking-tight" style={{ ...mono, color: "var(--t-text)" }}>
            Analytics
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {/* Explain this (Super Galacha) */}
          <button
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent("super-galacha:open", {
                  detail: { prefill: "Explain what's happening in this analytics view. What's the biggest opportunity right now?" },
                }),
              );
            }}
            className="group flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
            style={{
              color: "#fff",
              background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
              boxShadow: "0 4px 20px rgba(124,58,237,0.2)",
            }}
            title="Ask Super Galacha to explain this analytics view"
          >
            <Robot weight="duotone" size={13} />
            Explain with AI
            <Sparkle weight="fill" size={9} className="opacity-80" />
          </button>

          {/* Time range */}
          <div className="flex gap-1 rounded-lg p-1" style={{ backgroundColor: "var(--t-well-bg)" }}>
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className="px-3 py-1 rounded-md text-[11px] font-medium transition-all"
                style={days === d
                  ? { background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }
                  : { color: "var(--t-text-muted)" }
                }
              >
                {d}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 md:grid-cols-6 gap-3">{Array.from({ length: 6 }).map((_, i) => <Sk key={i} className="h-20 rounded-2xl" />)}</div>
          <div className="grid grid-cols-12 gap-3"><Sk className="col-span-8 h-40 rounded-2xl" /><Sk className="col-span-4 h-40 rounded-2xl" /></div>
          <div className="grid grid-cols-3 gap-3">{Array.from({ length: 3 }).map((_, i) => <Sk key={i} className="h-32 rounded-2xl" />)}</div>
        </div>
      ) : !data || !t ? (
        <div className="flex items-center justify-center flex-1">
          <p className="text-[13px]" style={{ color: "var(--t-text-faint)" }}>No data yet. Sessions will appear here once recorded.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Row 1: Stat cards — compact */}
          <div className="grid grid-cols-4 md:grid-cols-6 lg:grid-cols-11 gap-2">
            {[
              { label: "Sessions", value: fmtN(t.sessions), icon: Pulse, color: "var(--t-glow)" },
              { label: "Visitors", value: fmtN(t.unique_visitors), icon: UsersThree, color: "#3b82f6" },
              { label: "Returning", value: fmtPct(t.return_visitor_rate), icon: UsersThree, color: "#14b8a6" },
              { label: "Duration", value: fmtMs(t.avg_duration_ms), icon: Clock, color: "#22c55e" },
              { label: "Evts/Sess", value: t.avg_events_per_session.toFixed(1), icon: CursorClick, color: "#f59e0b" },
              { label: "Bounce", value: fmtPct(t.bounce_rate), icon: TrendDown, color: t.bounce_rate > 0.5 ? "#ef4444" : "#22c55e" },
              { label: "Errors", value: fmtPct(t.error_rate), icon: Warning, color: t.error_rate > 0.1 ? "#ef4444" : "#22c55e" },
              { label: "1st Click", value: t.first_interaction_ms > 0 ? fmtMs(t.first_interaction_ms) : "—", icon: Cursor, color: "#06b6d4" },
              { label: "Data/Sess", value: t.avg_data_transfer_kb > 0 ? `${t.avg_data_transfer_kb.toFixed(0)}KB` : "—", icon: HardDrives, color: "#8b5cf6" },
              { label: "Depth", value: t.avg_session_depth.toFixed(1), icon: ChartBar, color: "#ec4899" },
              { label: "Events", value: fmtN(t.events), icon: Lightning, color: "#a855f7" },
            ].map((s) => (
              <div key={s.label} className="rounded-lg p-2" style={panel}>
                <s.icon weight="duotone" size={14} className="mb-1" style={{ color: s.color }} />
                <p className="text-[15px] font-bold" style={{ ...mono, color: "var(--t-text)" }}>{s.value}</p>
                <p className="text-[8px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>{s.label}</p>
              </div>
            ))}
          </div>

          {/* Row 2: Sessions chart + Device donut */}
          <div className="grid grid-cols-12 gap-2">
            <Card title={`Sessions / ${days}d`} icon={ChartBar} className="col-span-12 lg:col-span-8">
              <SessionsChart data={data.sessions_per_day} />
              <div className="flex justify-between mt-1">
                <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{data.sessions_per_day[0]?.date}</span>
                <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{data.sessions_per_day[data.sessions_per_day.length - 1]?.date}</span>
              </div>
            </Card>
            <Card title="Devices" icon={Monitor} className="col-span-12 lg:col-span-4">
              <Donut items={data.device_breakdown} />
            </Card>
          </div>

          {/* Row 3: Connection + Peak Hours + Browser */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Card title="Connection" icon={WifiHigh}>
              <HBars items={data.connection_breakdown} color="#22c55e" />
            </Card>
            <Card title="Peak Hours" icon={Clock}>
              <PeakHours data={data.peak_hours} />
              <div className="flex justify-between mt-1">
                <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>0:00</span>
                <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>12:00</span>
                <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>23:00</span>
              </div>
            </Card>
            <Card title="Browsers" icon={Globe}>
              <HBars items={data.browser_breakdown} color="#3b82f6" />
            </Card>
          </div>

          {/* Row 4: World Map */}
          <Card title="Visitors Around the World" icon={MapPin} className="col-span-full">
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 lg:col-span-9" style={{ minHeight: 220 }}>
                <WorldMap items={data.geo_breakdown} />
              </div>
              <div className="col-span-12 lg:col-span-3">
                <GeoList items={data.geo_breakdown} />
              </div>
            </div>
          </Card>

          {/* Row 5: Top Pages + Referrers */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <Card title="Top Pages" icon={FileText}>
              <HBars items={data.top_pages.map(p => ({ ...p, name: p.name.replace(/https?:\/\/[^/]+/, '') || '/' }))} color="#a855f7" />
            </Card>
            <Card title="Referrers" icon={LinkSimple}>
              <HBars items={data.referrer_breakdown} color="#f59e0b" />
            </Card>
          </div>

          {/* Row 6: OS + Screens + Languages + Color scheme */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Card title="OS" icon={DeviceMobile}>
              <HBars items={data.os_breakdown} color="#6366f1" />
            </Card>
            <Card title="Screens" icon={Monitor}>
              <HBars items={data.screen_breakdown} color="#ec4899" />
            </Card>
            <Card title="Languages" icon={Translate}>
              <HBars items={data.language_breakdown} color="#14b8a6" />
            </Card>
            <Card title="Color Scheme" icon={Sun}>
              <div className="flex items-center gap-3 mt-1">
                {data.color_scheme_breakdown.map((s) => (
                  <div key={s.name} className="flex items-center gap-1.5">
                    {s.name === "dark" ? <Moon weight="duotone" size={14} style={{ color: "#a78bfa" }} /> : <Sun weight="duotone" size={14} style={{ color: "#f59e0b" }} />}
                    <span className="text-[12px] font-medium" style={{ color: "var(--t-text)" }}>{s.name}</span>
                    <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{fmtN(s.count)}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Row 7: Day of Week + Session Depth + New vs Returning */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Card title="Day of Week" icon={ChartBar}>
              {(() => {
                const max = Math.max(...data.day_of_week.map(d => d.count), 1);
                return (
                  <div className="flex items-end gap-1" style={{ height: 60 }}>
                    {data.day_of_week.map((d) => (
                      <div key={d.name} className="flex-1 flex flex-col items-center gap-1">
                        <div
                          className="w-full rounded-t-sm"
                          style={{
                            height: `${Math.max(4, (d.count / max) * 50)}px`,
                            background: ["Sat", "Sun"].includes(d.name)
                              ? "var(--t-glow)"
                              : "var(--t-well-bg)",
                          }}
                        />
                        <span className="text-[8px]" style={{ color: "var(--t-text-faint)" }}>{d.name}</span>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </Card>
            <Card title="Session Depth" icon={Pulse}>
              <HBars items={data.session_depth} color="#a855f7" />
            </Card>
            <Card title="New vs Returning" icon={UsersThree}>
              <Donut items={data.new_vs_returning} />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
