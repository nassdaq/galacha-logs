"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import type { ProjectAnalytics } from "@/lib/types";
import { codeToFlag } from "@/lib/geo";
import {
  AreaChart, BarList, DonutChart,
} from "@tremor/react";
import {
  ArrowLeft, Activity, Users, Clock, MousePointerClick,
  TrendingDown, Zap, Wifi, Globe, Monitor, Smartphone,
  BarChart3, FileText, Link2, Languages, Sun, Moon,
  AlertTriangle, MousePointer, HardDrive,
} from "lucide-react";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = { backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" };

function fmtN(n: number) { if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`; if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`; return n.toLocaleString(); }
function fmtMs(ms: number) { const s = Math.floor(ms / 1000); const m = Math.floor(s / 60); if (m > 0) return `${m}m ${s % 60}s`; return `${s}s`; }
function fmtPct(n: number) { return `${(n * 100).toFixed(1)}%`; }

function Sk({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded ${className}`} style={{ backgroundColor: "var(--t-skeleton)" }} />;
}

/* ── Tremor-based charts ── */

function SessionsChart({ data }: { data: Array<{ date: string; count: number }> }) {
  const chartData = data.map(d => ({ date: d.date.slice(5), Sessions: d.count }));
  return (
    <AreaChart
      className="h-[100px] -mx-2"
      data={chartData}
      index="date"
      categories={["Sessions"]}
      colors={["violet"]}
      showXAxis={false}
      showYAxis={false}
      showGridLines={false}
      showLegend={false}
      curveType="monotone"
      showAnimation
    />
  );
}

function HBars({ items, color = "violet" }: { items: Array<{ name: string; count: number }>; color?: string }) {
  const barData = items.slice(0, 8).map(i => ({ name: i.name, value: i.count }));
  return <BarList data={barData} color={color as "violet"} showAnimation className="text-[11px]" />;
}

function DeviceDonut({ items }: { items: Array<{ name: string; count: number }> }) {
  const chartData = items.map(i => ({ name: i.name, value: i.count }));
  return (
    <div className="flex items-center gap-3">
      <DonutChart
        className="w-[80px] h-[80px]"
        data={chartData}
        category="value"
        index="name"
        colors={["violet", "blue", "emerald", "amber", "rose"]}
        showLabel={false}
        showAnimation
        showTooltip
      />
      <div className="space-y-1 min-w-0">
        {items.slice(0, 5).map((item, i) => {
          const colors = ["#a78bfa", "#3b82f6", "#22c55e", "#f59e0b", "#f43f5e"];
          return (
            <div key={item.name} className="flex items-center gap-1.5">
              <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: colors[i % colors.length] }} />
              <span className="text-[10px] truncate" style={{ color: "var(--t-text)" }}>{item.name}</span>
              <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>{fmtN(item.count)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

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
          className="flex-1 rounded-t-sm transition-all"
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

function GeoList({ items }: { items: Array<{ country: string; country_code: string | null; city: string | null; count: number }> }) {
  const byCountry: Record<string, { code: string | null; count: number }> = {};
  items.forEach(i => {
    const key = i.country;
    if (!byCountry[key]) byCountry[key] = { code: i.country_code, count: 0 };
    byCountry[key].count += i.count;
  });
  const sorted = Object.entries(byCountry).sort((a, b) => b[1].count - a[1].count).slice(0, 8);
  const barData = sorted.map(([country, { code, count }]) => ({
    name: `${code ? codeToFlag(code) : "🌍"} ${country}`,
    value: count,
  }));
  return <BarList data={barData} color="violet" showAnimation className="text-[11px]" />;
}

/* ── Card wrapper ── */
function Card({ title, icon: Icon, children, className = "" }: { title: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl p-4 ${className}`} style={panel}>
      <div className="flex items-center gap-1.5 mb-3">
        <Icon className="w-3.5 h-3.5" style={{ color: "var(--t-glow)" }} />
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
            <ArrowLeft className="w-3.5 h-3.5" />
            {projectName || "Project"}
          </Link>
          <h1 className="text-[20px] font-semibold tracking-tight" style={{ ...mono, color: "var(--t-text)" }}>
            Analytics
          </h1>
        </div>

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
              { label: "Sessions", value: fmtN(t.sessions), icon: Activity, color: "var(--t-glow)" },
              { label: "Visitors", value: fmtN(t.unique_visitors), icon: Users, color: "#3b82f6" },
              { label: "Returning", value: fmtPct(t.return_visitor_rate), icon: Users, color: "#14b8a6" },
              { label: "Duration", value: fmtMs(t.avg_duration_ms), icon: Clock, color: "#22c55e" },
              { label: "Evts/Sess", value: t.avg_events_per_session.toFixed(1), icon: MousePointerClick, color: "#f59e0b" },
              { label: "Bounce", value: fmtPct(t.bounce_rate), icon: TrendingDown, color: t.bounce_rate > 0.5 ? "#ef4444" : "#22c55e" },
              { label: "Errors", value: fmtPct(t.error_rate), icon: AlertTriangle, color: t.error_rate > 0.1 ? "#ef4444" : "#22c55e" },
              { label: "1st Click", value: t.first_interaction_ms > 0 ? fmtMs(t.first_interaction_ms) : "—", icon: MousePointer, color: "#06b6d4" },
              { label: "Data/Sess", value: t.avg_data_transfer_kb > 0 ? `${t.avg_data_transfer_kb.toFixed(0)}KB` : "—", icon: HardDrive, color: "#8b5cf6" },
              { label: "Depth", value: t.avg_session_depth.toFixed(1), icon: BarChart3, color: "#ec4899" },
              { label: "Events", value: fmtN(t.events), icon: Zap, color: "#a855f7" },
            ].map((s) => (
              <div key={s.label} className="rounded-lg p-2" style={panel}>
                <s.icon className="w-3.5 h-3.5 mb-1" style={{ color: s.color }} />
                <p className="text-[15px] font-bold" style={{ ...mono, color: "var(--t-text)" }}>{s.value}</p>
                <p className="text-[8px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>{s.label}</p>
              </div>
            ))}
          </div>

          {/* Row 2: Sessions chart + Device donut */}
          <div className="grid grid-cols-12 gap-2">
            <Card title={`Sessions / ${days}d`} icon={BarChart3} className="col-span-12 lg:col-span-8">
              <SessionsChart data={data.sessions_per_day} />
              <div className="flex justify-between mt-1">
                <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{data.sessions_per_day[0]?.date}</span>
                <span className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>{data.sessions_per_day[data.sessions_per_day.length - 1]?.date}</span>
              </div>
            </Card>
            <Card title="Devices" icon={Monitor} className="col-span-12 lg:col-span-4">
              <DeviceDonut items={data.device_breakdown} />
            </Card>
          </div>

          {/* Row 3: Connection + Peak Hours + Browser */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Card title="Connection" icon={Wifi}>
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

          {/* Row 4: Geo + Top Pages + Referrers */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Card title="Geography" icon={Globe}>
              <GeoList items={data.geo_breakdown} />
            </Card>
            <Card title="Top Pages" icon={FileText}>
              <HBars items={data.top_pages.map(p => ({ ...p, name: p.name.replace(/https?:\/\/[^/]+/, '') || '/' }))} color="#a855f7" />
            </Card>
            <Card title="Referrers" icon={Link2}>
              <HBars items={data.referrer_breakdown} color="#f59e0b" />
            </Card>
          </div>

          {/* Row 5: OS + Screens + Languages + Color scheme */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Card title="OS" icon={Smartphone}>
              <HBars items={data.os_breakdown} color="#6366f1" />
            </Card>
            <Card title="Screens" icon={Monitor}>
              <HBars items={data.screen_breakdown} color="#ec4899" />
            </Card>
            <Card title="Languages" icon={Languages}>
              <HBars items={data.language_breakdown} color="#14b8a6" />
            </Card>
            <Card title="Color Scheme" icon={Sun}>
              <div className="flex items-center gap-3 mt-1">
                {data.color_scheme_breakdown.map((s) => (
                  <div key={s.name} className="flex items-center gap-1.5">
                    {s.name === "dark" ? <Moon className="w-3.5 h-3.5" style={{ color: "#a78bfa" }} /> : <Sun className="w-3.5 h-3.5" style={{ color: "#f59e0b" }} />}
                    <span className="text-[12px] font-medium" style={{ color: "var(--t-text)" }}>{s.name}</span>
                    <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{fmtN(s.count)}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Row 6: Day of Week + Session Depth + New vs Returning */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Card title="Day of Week" icon={BarChart3}>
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
            <Card title="Session Depth" icon={Activity}>
              <HBars items={data.session_depth} color="#a855f7" />
            </Card>
            <Card title="New vs Returning" icon={Users}>
              <DeviceDonut items={data.new_vs_returning} />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
