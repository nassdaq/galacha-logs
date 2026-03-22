"use client";

import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import type { AdminStats } from "@/lib/types";
import { countryNameToFlag, codeToFlag } from "@/lib/geo";
import {
  Users, FolderOpen, Play, Zap, HardDrive,
  AlertTriangle, ShieldAlert, Trash2,
} from "lucide-react";

function fmtB(b: number) { if (!b) return "0 B"; const k=1024,s=["B","KB","MB","GB"]; const i=Math.floor(Math.log(b)/Math.log(k)); return `${(b/Math.pow(k,i)).toFixed(1)} ${s[i]}`; }
function fmtN(n: number) { if (n>=1e6) return `${(n/1e6).toFixed(1)}M`; if (n>=1e3) return `${(n/1e3).toFixed(1)}K`; return n.toLocaleString(); }
function fmtD(iso: string) { return new Date(iso).toLocaleDateString("en-US",{month:"short",day:"numeric"}); }

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = { backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" };

function Sk({ className="", style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`animate-pulse rounded ${className}`} style={{ backgroundColor: "var(--t-skeleton)", ...style }} />;
}

function Spark({ data }: { data: AdminStats["sessions_per_day"] }) {
  const max = Math.max(...data.map(d => d.count), 1);
  const W = 500, H = 80;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full" preserveAspectRatio="none">
      <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--t-gradient-from)" stopOpacity=".9"/><stop offset="100%" stopColor="var(--t-gradient-to)" stopOpacity=".4"/></linearGradient></defs>
      {data.map((d, i) => {
        const h = (d.count / max) * H;
        const x = i * (W / data.length) + .5;
        const w = W / data.length - 1;
        return <rect key={i} x={x} y={H-h} width={Math.max(w,1)} height={h} rx={1.5} fill="url(#sg)" />;
      })}
    </svg>
  );
}

export default function AdminPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<string | null>(null);
  const [confirmClean, setConfirmClean] = useState(false);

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
    <div className="flex-1 flex items-center justify-center"><div className="text-center">
      <ShieldAlert className="w-10 h-10 mx-auto mb-2" style={{ color: "var(--t-text-faint)" }} />
      <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>Admin access required.</p>
    </div></div>
  );

  if (error) return (
    <div className="flex-1 flex items-center justify-center"><div className="text-center">
      <AlertTriangle className="w-10 h-10 mx-auto mb-2" style={{ color: "#ef4444" }} />
      <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>{error}</p>
    </div></div>
  );

  const s = stats;
  const deviceColors = ["#a855f7", "#3b82f6", "#22c55e", "#f59e0b"];
  const deviceTotal = s ? s.device_breakdown.reduce((a, d) => a + d.count, 0) || 1 : 1;

  const statItems = s ? [
    { label: "Users", value: fmtN(s.users.total), sub: `+${s.users.this_month} this month`, icon: Users, color: "#a855f7" },
    { label: "Projects", value: fmtN(s.projects.total), sub: `+${s.projects.this_month} this month`, icon: FolderOpen, color: "#3b82f6" },
    { label: "Sessions", value: fmtN(s.sessions.total), sub: `${s.sessions.today} today`, icon: Play, color: "#22c55e" },
    { label: "Events", value: fmtN(s.sessions.total_events), sub: `${fmtN(s.sessions.this_week)} this week`, icon: Zap, color: "#f59e0b" },
    { label: "Storage", value: fmtB(s.storage.total_compressed_bytes), sub: `${fmtN(s.storage.total_segments)} segments`, icon: HardDrive, color: "#ef4444" },
  ] : [];

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      {/* Header — matches DashboardHeader style */}
      <div className="flex items-center justify-between mb-4 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-[18px] md:text-[22px] font-semibold tracking-tight" style={{ ...mono, color: "var(--t-text)" }}>
            Admin <span style={{ color: "var(--t-glow)" }}>Panel</span>
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {cleanResult && <span className="text-[11px]" style={{ color: "#22c55e" }}>{cleanResult}</span>}
          {s && (
            <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>
              {s.credits.total_used} credits used{s.credits.users_at_limit > 0 ? ` · ${s.credits.users_at_limit} at limit` : ""}
            </span>
          )}
          {s && !confirmClean && (
            <button
              disabled={cleaning}
              onClick={() => { setConfirmClean(true); setTimeout(() => setConfirmClean(false), 5000); }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all disabled:opacity-50"
              style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.2)" }}
            >
              <Trash2 className="w-3 h-3" />
              Clean Zombies
            </button>
          )}
          {s && confirmClean && (
            <div className="flex items-center gap-2">
              <span className="text-[11px]" style={{ color: "#ef4444" }}>Delete all zombies?</span>
              <button
                disabled={cleaning}
                onClick={async () => {
                  setCleaning(true);
                  setCleanResult(null);
                  setConfirmClean(false);
                  try {
                    const r = await api.adminCleanupZombies();
                    setCleanResult(`Cleaned ${r.deleted} zombie${r.deleted !== 1 ? "s" : ""}`);
                    const fresh = await api.getAdminStats();
                    setStats(fresh);
                  } catch { setCleanResult("Failed"); }
                  setCleaning(false);
                }}
                className="px-3 py-1.5 rounded-lg text-[11px] font-medium disabled:opacity-50"
                style={{ backgroundColor: "#ef4444", color: "#fff" }}
              >
                {cleaning ? "Cleaning…" : "Yes, clean"}
              </button>
              <button
                onClick={() => setConfirmClean(false)}
                className="px-3 py-1.5 rounded-lg text-[11px] font-medium"
                style={{ color: "var(--t-text-faint)", border: "1px solid var(--t-separator)" }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Stats row — same size as QuickStats on user dashboard */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 md:gap-4 shrink-0">
        {loading ? Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="rounded-2xl p-5 flex flex-col" style={panel}>
            <div className="w-10 h-10 rounded-xl mb-3 animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
            <Sk className="h-7 w-14 rounded mb-1" />
            <Sk className="h-3 w-20 rounded" />
          </div>
        )) : statItems.map(item => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="rounded-2xl p-5 flex flex-col" style={panel}>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ backgroundColor: "var(--t-well-bg)" }}>
                <Icon className="w-[18px] h-[18px]" style={{ color: item.color }} />
              </div>
              <p className="text-[22px] font-semibold" style={{ ...mono, color: "var(--t-text)" }}>{item.value}</p>
              <p className="text-[12px] mt-0.5" style={{ color: "var(--t-text-muted)" }}>{item.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Main grid — fills remaining viewport */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 md:gap-5 mt-4 md:mt-5 lg:flex-1 lg:min-h-0">

        {/* Left col: Chart (top half) + Projects (bottom half) */}
        <div className="lg:col-span-5 flex flex-col gap-4 md:gap-5 min-h-0">
          {/* Chart */}
          <div className="rounded-2xl p-4 md:p-5 flex flex-col h-[180px] md:h-[200px] lg:h-auto" style={{ ...panel, flex: "0 0 45%" }}>
            <div className="flex items-center justify-between mb-3 shrink-0">
              <h3 className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>Sessions / 30 days</h3>
              {s && <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>{s.sessions.this_month} this month</span>}
            </div>
            <div className="flex-1 min-h-0">
              {loading ? <Sk className="w-full h-full rounded-lg" /> : s ? <Spark data={s.sessions_per_day} /> : null}
            </div>
          </div>

          {/* Projects */}
          <div className="rounded-2xl p-4 md:p-5 flex flex-col h-[200px] md:h-[220px] lg:h-auto lg:flex-1 min-h-0" style={panel}>
            <h3 className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 shrink-0" style={{ color: "var(--t-text-muted)" }}>Top Projects</h3>
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {loading ? (
                <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Sk key={i} className="h-5 w-full rounded" />)}</div>
              ) : s ? (
                <table className="w-full text-[12px]"><tbody>
                  {s.top_projects.map((p, i) => (
                    <tr key={i} style={{ borderBottom: "1px solid var(--t-separator)" }}>
                      <td className="py-2.5 w-6" style={{ ...mono, color: "var(--t-text-faint)" }}>{i+1}</td>
                      <td className="py-2.5 font-medium" style={{ color: "var(--t-text)" }}>{p.name}</td>
                      <td className="py-2.5 text-right" style={{ ...mono, color: "var(--t-text-muted)" }}>{p.session_count} sessions</td>
                      <td className="py-2.5 text-right pl-2" style={{ ...mono, color: "var(--t-text-faint)" }}>{fmtN(p.event_count)}e</td>
                    </tr>
                  ))}
                </tbody></table>
              ) : null}
            </div>
          </div>
        </div>

        {/* Center col: Geo + Devices */}
        <div className="lg:col-span-4 flex flex-col gap-4 md:gap-5 min-h-0">
          {/* Geo */}
          <div className="rounded-2xl p-4 md:p-5 flex flex-col h-[220px] md:h-[240px] lg:h-auto lg:flex-1 min-h-0" style={panel}>
            <h3 className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 shrink-0" style={{ color: "var(--t-text-muted)" }}>Geography</h3>
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {loading ? (
                <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Sk key={i} className="h-4 w-full rounded" />)}</div>
              ) : s ? (
                <div className="space-y-2">
                  {s.geo_breakdown.map((g, i) => (
                    <div key={i} className="flex items-center gap-2.5">
                      <span className="text-[12px] w-28 shrink-0 truncate" style={{ color: "var(--t-text)" }}>
                        {g.country_code ? codeToFlag(g.country_code) : countryNameToFlag(g.country)} {g.country}
                      </span>
                      <div className="flex-1 h-3 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                        <div className="h-full rounded-full" style={{ width: `${(g.count/geoMax)*100}%`, background: "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))", minWidth: "3px" }} />
                      </div>
                      <span className="text-[11px] w-8 text-right shrink-0" style={{ ...mono, color: "var(--t-text-faint)" }}>{g.count}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* Devices */}
          <div className="rounded-2xl p-4 md:p-5 h-[120px] md:h-[130px] lg:h-auto shrink-0" style={{ ...panel, flex: "0 0 25%" }}>
            <h3 className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3" style={{ color: "var(--t-text-muted)" }}>Devices</h3>
            {loading ? <Sk className="h-4 w-full rounded" /> : s ? (
              <div>
                <div className="flex h-4 rounded-full overflow-hidden mb-2.5" style={{ backgroundColor: "var(--t-well-bg)" }}>
                  {s.device_breakdown.map((d, i) => (
                    <div key={i} className="h-full" style={{ width: `${(d.count/deviceTotal)*100}%`, backgroundColor: deviceColors[i%deviceColors.length] }} />
                  ))}
                </div>
                <div className="flex gap-4">
                  {s.device_breakdown.map((d, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-[11px]">
                      <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: deviceColors[i%deviceColors.length] }} />
                      <span style={{ color: "var(--t-text-muted)" }}>{d.device_type}</span>
                      <span style={{ ...mono, color: "var(--t-text)" }}>{d.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Right col: Users */}
        <div className="lg:col-span-3 flex flex-col min-h-0">
          <div className="rounded-2xl p-4 md:p-5 flex flex-col h-[300px] md:h-[340px] lg:h-auto lg:flex-1 min-h-0" style={panel}>
            <h3 className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 shrink-0" style={{ color: "var(--t-text-muted)" }}>Recent Users</h3>
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {loading ? (
                <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse"><Sk className="w-8 h-8 rounded-full" /><div className="flex-1"><Sk className="h-3.5 w-24 rounded mb-1" /><Sk className="h-3 w-16 rounded" /></div></div>
                ))}</div>
              ) : s ? (
                <div className="space-y-0.5">
                  {s.recent_users.map(u => (
                    <div key={u.id} className="flex items-center gap-3 py-2.5" style={{ borderBottom: "1px solid var(--t-separator)" }}>
                      {u.avatar_url ? (
                        <img src={u.avatar_url} alt="" className="w-8 h-8 rounded-full shrink-0 object-cover" />
                      ) : (
                        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
                          {(u.display_name || u.email).charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12px] font-medium truncate" style={{ color: "var(--t-text)" }}>{u.display_name || u.email.split("@")[0]}</span>
                          <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: "var(--t-badge-bg)", color: "var(--t-badge-text)" }}>{u.plan}</span>
                        </div>
                        <p className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>{fmtD(u.created_at)} · {u.project_count}P · {u.session_count}S</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
