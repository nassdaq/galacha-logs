"use client";

import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import type { AdminStats } from "@/lib/types";
import { countryNameToFlag, codeToFlag } from "@/lib/geo";
import {
  Users, FolderOpen, Play, Zap, HardDrive,
  AlertTriangle, ShieldAlert,
} from "lucide-react";

function fmtB(b: number) { if (!b) return "0B"; const k=1024,s=["B","KB","MB","GB"]; const i=Math.floor(Math.log(b)/Math.log(k)); return `${(b/Math.pow(k,i)).toFixed(1)}${s[i]}`; }
function fmtN(n: number) { if (n>=1e6) return `${(n/1e6).toFixed(1)}M`; if (n>=1e3) return `${(n/1e3).toFixed(1)}K`; return n.toLocaleString(); }
function fmtD(iso: string) { return new Date(iso).toLocaleDateString("en-US",{month:"short",day:"numeric"}); }
function sDate(iso: string) { const d=new Date(iso); return `${d.getMonth()+1}/${d.getDate()}`; }

const m: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const c: React.CSSProperties = { backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" };

function Sk({ className="", style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`animate-pulse rounded ${className}`} style={{ backgroundColor: "var(--t-skeleton)", ...style }} />;
}

/* Sparkline-style mini bar chart */
function Spark({ data }: { data: AdminStats["sessions_per_day"] }) {
  const max = Math.max(...data.map(d => d.count), 1);
  const W = 500, H = 50;
  return (
    <svg viewBox={`0 0 ${W} ${H + 12}`} className="w-full" preserveAspectRatio="none">
      <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--t-gradient-from)" stopOpacity=".9"/><stop offset="100%" stopColor="var(--t-gradient-to)" stopOpacity=".4"/></linearGradient></defs>
      {data.map((d, i) => {
        const h = (d.count / max) * H;
        const x = i * (W / data.length) + .5;
        const w = W / data.length - 1;
        return <rect key={i} x={x} y={H-h} width={Math.max(w,1)} height={h} rx={1.5} fill="url(#sg)" />;
      })}
      <line x1="0" y1={H} x2={W} y2={H} stroke="var(--t-separator)" strokeWidth=".5" />
      {data.filter((_,i) => i % 10 === 0).map((d, i) => (
        <text key={i} x={data.indexOf(d) * (W/data.length)} y={H+10} fontSize="7" fill="var(--t-text-faint)">{sDate(d.date)}</text>
      ))}
    </svg>
  );
}

export default function AdminPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getAdminStats()
      .then(d => { setStats(d); setLoading(false); })
      .catch((e: Error) => {
        const msg = e.message || "";
        setError(msg.includes("401") || msg.includes("403") || msg.includes("Unauthorized") ? "denied" : msg);
        setLoading(false);
      });
  }, []);

  const geoMax = useMemo(() => stats ? Math.max(...stats.geo_breakdown.map(g => g.count), 1) : 1, [stats]);

  if (error === "denied") return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center">
        <ShieldAlert className="w-10 h-10 mx-auto mb-2" style={{ color: "var(--t-text-faint)" }} />
        <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>Admin access required.</p>
      </div>
    </div>
  );

  if (error) return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center">
        <AlertTriangle className="w-10 h-10 mx-auto mb-2" style={{ color: "#ef4444" }} />
        <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>{error}</p>
      </div>
    </div>
  );

  const s = stats;
  const deviceColors = ["#a855f7", "#3b82f6", "#22c55e", "#f59e0b"];
  const deviceTotal = s ? s.device_breakdown.reduce((a, d) => a + d.count, 0) || 1 : 1;

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-3 animate-fade-in">
      {/* Row 1: Header + Stats inline */}
      <div className="flex items-center gap-4 shrink-0">
        <h1 className="text-lg font-bold shrink-0" style={{ color: "var(--t-text)" }}>Admin</h1>
        <span className="text-[9px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full shrink-0" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>管理者</span>
        {s && <span className="ml-auto text-[10px] shrink-0" style={{ color: "var(--t-text-faint)" }}>{s.credits.total_used} credits{s.credits.users_at_limit > 0 ? ` · ${s.credits.users_at_limit} at limit` : ""}</span>}
      </div>

      {/* Row 2: 5 stat pills — single row always */}
      <div className="grid grid-cols-5 gap-2 shrink-0">
        {loading ? Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="rounded-lg p-2.5" style={c}><Sk className="h-3 w-10 rounded mb-1.5" /><Sk className="h-5 w-8 rounded" /></div>
        )) : s ? [
          { l: "Users", v: fmtN(s.users.total), icon: Users, color: "#a855f7" },
          { l: "Projects", v: fmtN(s.projects.total), icon: FolderOpen, color: "#3b82f6" },
          { l: "Sessions", v: fmtN(s.sessions.total), icon: Play, color: "#22c55e" },
          { l: "Events", v: fmtN(s.sessions.total_events), icon: Zap, color: "#f59e0b" },
          { l: "Storage", v: fmtB(s.storage.total_compressed_bytes), icon: HardDrive, color: "#ef4444" },
        ].map(item => {
          const Icon = item.icon;
          return (
            <div key={item.l} className="rounded-lg p-2.5" style={c}>
              <div className="flex items-center gap-1.5 mb-1">
                <Icon className="w-3 h-3" style={{ color: item.color }} />
                <span className="text-[9px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>{item.l}</span>
              </div>
              <p className="text-base font-bold" style={{ ...m, color: "var(--t-text)" }}>{item.v}</p>
            </div>
          );
        }) : null}
      </div>

      {/* Row 3: Main grid — fills remaining space */}
      <div className="grid grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Left: Chart + Projects stacked */}
        <div className="col-span-12 lg:col-span-5 flex flex-col gap-3 min-h-0">
          {/* Chart */}
          <div className="rounded-lg p-3 shrink-0" style={c}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-medium" style={{ color: "var(--t-text-muted)" }}>Sessions / 30d</span>
              {s && <span className="text-[9px]" style={{ ...m, color: "var(--t-text-faint)" }}>{s.sessions.today} today</span>}
            </div>
            {loading ? <Sk className="w-full rounded" style={{ height: 62 }} /> : s ? <Spark data={s.sessions_per_day} /> : null}
          </div>

          {/* Projects */}
          <div className="rounded-lg p-3 flex-1 min-h-0 flex flex-col" style={c}>
            <span className="text-[10px] font-medium mb-2 shrink-0" style={{ color: "var(--t-text-muted)" }}>Top Projects</span>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Sk key={i} className="h-4 w-full rounded" />)}</div>
            ) : s ? (
              <div className="overflow-y-auto flex-1 min-h-0">
                <table className="w-full text-[10px]"><tbody>
                  {s.top_projects.map((p, i) => (
                    <tr key={i} style={{ borderBottom: "1px solid var(--t-separator)" }}>
                      <td className="py-1.5 w-5" style={{ ...m, color: "var(--t-text-faint)" }}>{i+1}</td>
                      <td className="py-1.5 font-medium" style={{ color: "var(--t-text)" }}>{p.name}</td>
                      <td className="py-1.5 text-right" style={{ ...m, color: "var(--t-text-muted)" }}>{p.session_count}s</td>
                      <td className="py-1.5 text-right pl-1.5" style={{ ...m, color: "var(--t-text-faint)" }}>{fmtN(p.event_count)}e</td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            ) : null}
          </div>
        </div>

        {/* Center: Geo + Devices stacked */}
        <div className="col-span-12 lg:col-span-4 flex flex-col gap-3 min-h-0">
          {/* Geo */}
          <div className="rounded-lg p-3 flex-1 min-h-0 flex flex-col" style={c}>
            <span className="text-[10px] font-medium mb-2 shrink-0" style={{ color: "var(--t-text-muted)" }}>Geography</span>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Sk key={i} className="h-3 w-full rounded" />)}</div>
            ) : s ? (
              <div className="overflow-y-auto flex-1 min-h-0 space-y-1.5">
                {s.geo_breakdown.map((g, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="text-[10px] w-24 shrink-0 truncate" style={{ color: "var(--t-text)" }}>
                      {g.country_code ? codeToFlag(g.country_code) : countryNameToFlag(g.country)} {g.country}
                    </span>
                    <div className="flex-1 h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <div className="h-full rounded-full" style={{ width: `${(g.count/geoMax)*100}%`, background: "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))", minWidth: "2px" }} />
                    </div>
                    <span className="text-[9px] w-6 text-right shrink-0" style={{ ...m, color: "var(--t-text-faint)" }}>{g.count}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Devices — inline bar instead of donut to save space */}
          <div className="rounded-lg p-3 shrink-0" style={c}>
            <span className="text-[10px] font-medium mb-2 block" style={{ color: "var(--t-text-muted)" }}>Devices</span>
            {loading ? <Sk className="h-4 w-full rounded" /> : s ? (
              <div>
                {/* Stacked bar */}
                <div className="flex h-3 rounded-full overflow-hidden mb-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                  {s.device_breakdown.map((d, i) => (
                    <div key={i} className="h-full" style={{ width: `${(d.count/deviceTotal)*100}%`, backgroundColor: deviceColors[i%deviceColors.length] }} />
                  ))}
                </div>
                <div className="flex gap-3">
                  {s.device_breakdown.map((d, i) => (
                    <div key={i} className="flex items-center gap-1 text-[9px]">
                      <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: deviceColors[i%deviceColors.length] }} />
                      <span style={{ color: "var(--t-text-muted)" }}>{d.device_type}</span>
                      <span style={{ ...m, color: "var(--t-text)" }}>{d.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Right: Users */}
        <div className="col-span-12 lg:col-span-3 flex flex-col min-h-0">
          <div className="rounded-lg p-3 flex-1 min-h-0 flex flex-col" style={c}>
            <span className="text-[10px] font-medium mb-2 shrink-0" style={{ color: "var(--t-text-muted)" }}>Recent Users</span>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="flex items-center gap-2 animate-pulse"><Sk className="w-7 h-7 rounded-full" /><div className="flex-1"><Sk className="h-2.5 w-20 rounded mb-1" /><Sk className="h-2 w-14 rounded" /></div></div>
              ))}</div>
            ) : s ? (
              <div className="overflow-y-auto flex-1 min-h-0 space-y-0.5">
                {s.recent_users.map(u => (
                  <div key={u.id} className="flex items-center gap-2 py-1.5" style={{ borderBottom: "1px solid var(--t-separator)" }}>
                    {u.avatar_url ? (
                      <img src={u.avatar_url} alt="" className="w-7 h-7 rounded-full shrink-0 object-cover" />
                    ) : (
                      <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
                        {(u.display_name || u.email).charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-medium truncate" style={{ color: "var(--t-text)" }}>{u.display_name || u.email.split("@")[0]}</span>
                        <span className="text-[7px] font-semibold uppercase px-1 py-0.5 rounded-full shrink-0" style={{ backgroundColor: "var(--t-badge-bg)", color: "var(--t-badge-text)" }}>{u.plan}</span>
                      </div>
                      <p className="text-[8px]" style={{ color: "var(--t-text-faint)" }}>{fmtD(u.created_at)} · {u.project_count}P · {u.session_count}S</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
