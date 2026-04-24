"use client";

import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import type { AdminStats } from "@/lib/types";
import StoragePanel from "@/components/StoragePanel";
import { countryNameToFlag, codeToFlag } from "@/lib/geo";
import {
  UsersThree, FolderOpen, Play, Lightning, HardDrives,
  Warning, ShieldWarning, Trash, MagnifyingGlass, Gift, Check,
} from "@phosphor-icons/react";

interface UserRow {
  id: string;
  email: string;
  display_name: string | null;
  avatar_url: string | null;
  plan: string;
  granted: number;
  purchased: number;
  used: number;
  total: number;
  remaining: number;
}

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

  // User search + grant credits
  const [userSearch, setUserSearch] = useState("");
  const [searchResults, setSearchResults] = useState<UserRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [grantAmount, setGrantAmount] = useState("");
  const [grantNote, setGrantNote] = useState("");
  const [granting, setGranting] = useState(false);
  const [grantSuccess, setGrantSuccess] = useState<string | null>(null);
  const [bulkAmount, setBulkAmount] = useState("");
  const [bulkNote, setBulkNote] = useState("");
  const [bulkGranting, setBulkGranting] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState(false);

  useEffect(() => {
    api.getAdminStats()
      .then(d => { setStats(d); setLoading(false); })
      .catch((e: Error) => {
        const msg = e.message || "";
        setError(msg.includes("401") || msg.includes("403") || msg.includes("Unauthorized") ? "denied" : msg);
        setLoading(false);
      });
  }, []);

  // User list: empty search loads recent 100; typing debounces filter.
  useEffect(() => {
    const q = userSearch.trim();
    setSearching(true);
    const t = setTimeout(() => {
      api.adminSearchUsers(q)
        .then((r) => setSearchResults(r.users))
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, q.length === 0 ? 0 : 300);
    return () => clearTimeout(t);
  }, [userSearch]);

  async function handleBulkGrant() {
    const amount = parseInt(bulkAmount, 10);
    if (isNaN(amount) || amount <= 0) return;
    if (!bulkConfirm) { setBulkConfirm(true); setTimeout(() => setBulkConfirm(false), 5000); return; }
    setBulkGranting(true);
    setBulkResult(null);
    setBulkConfirm(false);
    try {
      const r = await api.adminGrantCreditsAll(amount, bulkNote || undefined);
      setBulkResult(`Granted ${amount.toLocaleString()} to ${r.users_affected} users (${r.total_granted.toLocaleString()} total)`);
      setBulkAmount("");
      setBulkNote("");
      // Refresh list
      const fresh = await api.adminSearchUsers(userSearch.trim());
      setSearchResults(fresh.users);
    } catch (e) {
      setBulkResult(`Failed: ${e instanceof Error ? e.message : "unknown"}`);
    } finally {
      setBulkGranting(false);
    }
  }

  async function handleGrant() {
    if (!selectedUser || !grantAmount) return;
    const amount = parseInt(grantAmount, 10);
    if (isNaN(amount) || amount <= 0) return;
    setGranting(true);
    setGrantSuccess(null);
    try {
      const r = await api.adminGrantCredits(selectedUser.id, amount, grantNote || undefined);
      setGrantSuccess(`Granted ${amount.toLocaleString()} credits to ${selectedUser.email}. New total: ${r.total.toLocaleString()}`);
      setGrantAmount("");
      setGrantNote("");
      // Update the selected user with fresh numbers
      setSelectedUser({
        ...selectedUser,
        granted: r.granted_credits,
        purchased: r.purchased_credits,
        used: r.used_total,
        total: r.total,
        remaining: r.remaining,
      });
      // Refresh search results too
      if (userSearch.trim().length >= 2) {
        const fresh = await api.adminSearchUsers(userSearch.trim());
        setSearchResults(fresh.users);
      }
    } catch (e) {
      setGrantSuccess(`Failed: ${e instanceof Error ? e.message : "unknown error"}`);
    } finally {
      setGranting(false);
    }
  }

  const geoMax = useMemo(() => stats ? Math.max(...stats.geo_breakdown.map(g => g.count), 1) : 1, [stats]);

  if (error === "denied") return (
    <div className="flex-1 flex items-center justify-center"><div className="text-center">
      <ShieldWarning weight="duotone" size={40} className="mx-auto mb-2" style={{ color: "var(--t-text-faint)" }} />
      <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>Admin access required.</p>
    </div></div>
  );

  if (error) return (
    <div className="flex-1 flex items-center justify-center"><div className="text-center">
      <Warning weight="duotone" size={40} className="mx-auto mb-2" style={{ color: "#ef4444" }} />
      <p className="text-sm" style={{ color: "var(--t-text-muted)" }}>{error}</p>
    </div></div>
  );

  const s = stats;
  const deviceColors = ["#a855f7", "#3b82f6", "#22c55e", "#f59e0b"];
  const deviceTotal = s ? s.device_breakdown.reduce((a, d) => a + d.count, 0) || 1 : 1;

  const statItems = s ? [
    { label: "Users", value: fmtN(s.users.total), sub: `+${s.users.this_month} this month`, icon: UsersThree, color: "#a855f7" },
    { label: "Projects", value: fmtN(s.projects.total), sub: `+${s.projects.this_month} this month`, icon: FolderOpen, color: "#3b82f6" },
    { label: "Sessions", value: fmtN(s.sessions.total), sub: `${s.sessions.today} today`, icon: Play, color: "#22c55e" },
    { label: "Events", value: fmtN(s.sessions.total_events), sub: `${fmtN(s.sessions.this_week)} this week`, icon: Lightning, color: "#f59e0b" },
    { label: "Storage", value: fmtB(s.storage.total_compressed_bytes), sub: `${fmtN(s.sessions.total)} sessions`, icon: HardDrives, color: "#ef4444" },
  ] : [];

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0 overflow-y-auto">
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
              <Trash weight="duotone" size={12} />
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
                <Icon weight="duotone" size={18} style={{ color: item.color }} />
              </div>
              <p className="text-[22px] font-semibold" style={{ ...mono, color: "var(--t-text)" }}>{item.value}</p>
              <p className="text-[12px] mt-0.5" style={{ color: "var(--t-text-muted)" }}>{item.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Main grid — natural height; outer div handles scroll */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 md:gap-5 mt-4 md:mt-5">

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

        {/* Right col: Grant Credits (search + form) */}
        <div className="lg:col-span-3 flex flex-col min-h-0">
          <div className="rounded-2xl p-4 md:p-5 flex flex-col h-[400px] md:h-[440px] lg:h-auto lg:flex-1 min-h-0" style={panel}>
            <h3 className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 shrink-0 flex items-center gap-2" style={{ color: "var(--t-text-muted)" }}>
              <Gift weight="duotone" size={14} />
              Grant Credits
            </h3>

            {/* Bulk grant — visible when no user selected */}
            {!selectedUser && (
              <div className="mb-3 pb-3 shrink-0" style={{ borderBottom: "1px solid var(--t-separator)" }}>
                <p className="text-[10px] uppercase tracking-wider mb-2" style={{ color: "var(--t-text-faint)" }}>Grant to ALL users</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={bulkAmount}
                    onChange={(e) => { setBulkAmount(e.target.value); setBulkConfirm(false); }}
                    placeholder="Amount"
                    className="px-2.5 py-1.5 rounded-lg text-[11px] outline-none"
                    style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                  />
                  <input
                    type="text"
                    value={bulkNote}
                    onChange={(e) => setBulkNote(e.target.value)}
                    placeholder="Note (optional)"
                    className="px-2.5 py-1.5 rounded-lg text-[11px] outline-none"
                    style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                  />
                </div>
                <button
                  disabled={bulkGranting || !bulkAmount || parseInt(bulkAmount, 10) <= 0}
                  onClick={handleBulkGrant}
                  className="mt-2 w-full py-1.5 rounded-lg text-[11px] font-medium disabled:opacity-50 flex items-center justify-center gap-1.5"
                  style={{
                    background: bulkConfirm ? "#ef4444" : "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                    color: "#fff",
                  }}
                >
                  {bulkGranting ? "Granting…" : bulkConfirm ? `Confirm: grant ${parseInt(bulkAmount || "0", 10).toLocaleString()} to everyone?` : (<><Gift weight="duotone" size={12} />Grant to All Users</>)}
                </button>
                {bulkResult && (
                  <p className="mt-2 text-[10px]" style={{ color: bulkResult.startsWith("Failed") ? "#ef4444" : "#22c55e" }}>
                    {bulkResult}
                  </p>
                )}
              </div>
            )}

            {/* Search input */}
            <div className="relative mb-3 shrink-0">
              <MagnifyingGlass weight="duotone" size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: "var(--t-text-faint)" }} />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => { setUserSearch(e.target.value); setSelectedUser(null); setGrantSuccess(null); }}
                placeholder="Search users… (empty = recent 100)"
                className="w-full pl-8 pr-3 py-2 rounded-lg text-[12px] outline-none"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
              />
            </div>

            {/* Results list OR selected user form */}
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {!selectedUser ? (
                <>
                  {searching && <p className="text-[11px] text-center py-4" style={{ color: "var(--t-text-faint)" }}>Loading…</p>}
                  {!searching && searchResults.length === 0 && (
                    <p className="text-[11px] text-center py-4" style={{ color: "var(--t-text-faint)" }}>No users found</p>
                  )}
                  <div className="space-y-0.5">
                    {searchResults.map(u => (
                      <button
                        key={u.id}
                        onClick={() => setSelectedUser(u)}
                        className="w-full flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg text-left hover:bg-surface-3/40 transition-colors"
                        style={{ borderBottom: "1px solid var(--t-separator)" }}
                      >
                        {u.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={u.avatar_url} alt="" className="w-8 h-8 rounded-full shrink-0 object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
                            {(u.display_name || u.email).charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] font-medium truncate" style={{ color: "var(--t-text)" }}>{u.display_name || u.email.split("@")[0]}</p>
                          <p className="text-[10px] truncate" style={{ color: "var(--t-text-faint)" }}>{u.email}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[11px] font-mono" style={{ color: "var(--t-text)" }}>{u.remaining.toLocaleString()}</p>
                          <p className="text-[9px]" style={{ color: "var(--t-text-faint)" }}>left</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  {/* Selected user panel */}
                  <div className="mb-3 pb-3" style={{ borderBottom: "1px solid var(--t-separator)" }}>
                    <button
                      onClick={() => { setSelectedUser(null); setGrantSuccess(null); }}
                      className="text-[10px] mb-2"
                      style={{ color: "var(--t-text-faint)" }}
                    >
                      ← Back to results
                    </button>
                    <div className="flex items-center gap-3 mb-3">
                      {selectedUser.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={selectedUser.avatar_url} alt="" className="w-10 h-10 rounded-full object-cover" />
                      ) : (
                        <div className="w-10 h-10 rounded-full flex items-center justify-center text-[13px] font-bold" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}>
                          {(selectedUser.display_name || selectedUser.email).charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium truncate" style={{ color: "var(--t-text)" }}>{selectedUser.display_name || selectedUser.email.split("@")[0]}</p>
                        <p className="text-[11px] truncate" style={{ color: "var(--t-text-faint)" }}>{selectedUser.email}</p>
                      </div>
                    </div>

                    {/* Credit breakdown */}
                    <div className="grid grid-cols-2 gap-2 mb-2">
                      <div className="rounded-lg px-2.5 py-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                        <p className="text-[9px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>Granted</p>
                        <p className="text-[14px] font-mono font-semibold" style={{ color: "var(--t-text)" }}>{selectedUser.granted.toLocaleString()}</p>
                      </div>
                      <div className="rounded-lg px-2.5 py-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                        <p className="text-[9px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>Purchased</p>
                        <p className="text-[14px] font-mono font-semibold" style={{ color: "var(--t-glow)" }}>{selectedUser.purchased.toLocaleString()}</p>
                      </div>
                      <div className="rounded-lg px-2.5 py-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                        <p className="text-[9px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>Used</p>
                        <p className="text-[14px] font-mono font-semibold" style={{ color: "var(--t-text-muted)" }}>{selectedUser.used.toLocaleString()}</p>
                      </div>
                      <div className="rounded-lg px-2.5 py-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                        <p className="text-[9px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>Remaining</p>
                        <p className="text-[14px] font-mono font-semibold" style={{ color: "#22c55e" }}>{selectedUser.remaining.toLocaleString()}</p>
                      </div>
                    </div>
                  </div>

                  {/* Grant form */}
                  <div className="space-y-2">
                    <input
                      type="number"
                      value={grantAmount}
                      onChange={(e) => setGrantAmount(e.target.value)}
                      placeholder="Amount to grant (e.g. 5000)"
                      className="w-full px-3 py-2 rounded-lg text-[12px] outline-none"
                      style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                    />
                    <input
                      type="text"
                      value={grantNote}
                      onChange={(e) => setGrantNote(e.target.value)}
                      placeholder="Note (optional, e.g. 'comp for billing bug')"
                      className="w-full px-3 py-2 rounded-lg text-[11px] outline-none"
                      style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                    />
                    <button
                      disabled={granting || !grantAmount || parseInt(grantAmount, 10) <= 0}
                      onClick={handleGrant}
                      className="w-full py-2 rounded-lg text-[12px] font-medium disabled:opacity-50 flex items-center justify-center gap-1.5"
                      style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
                    >
                      {granting ? "Granting…" : (<><Gift weight="duotone" size={14} />Grant Credits</>)}
                    </button>
                    {grantSuccess && (
                      <div className="p-2 rounded-lg text-[11px] flex items-start gap-1.5" style={{ backgroundColor: grantSuccess.startsWith("Failed") ? "rgba(239,68,68,0.1)" : "rgba(34,197,94,0.1)", color: grantSuccess.startsWith("Failed") ? "#ef4444" : "#22c55e" }}>
                        <Check weight="duotone" size={12} className="mt-0.5 shrink-0" />
                        <span>{grantSuccess}</span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Storage routing — bottom, collapsed by default */}
      <div className="mt-4 md:mt-5 mb-6">
        <StoragePanel />
      </div>
    </div>
  );
}
