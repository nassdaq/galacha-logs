"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import {
  ArrowLeft,
  Gauge,
  MousePointerClick,
  ScrollText,
  Globe2,
  Route,
  AlertTriangle,
  Search,
  TrendingUp,
  TrendingDown,
  Minus,
  Zap,
  Clock,
  BarChart3,
} from "lucide-react";

// Types
interface WebVitals {
  avg_lcp: number | null;
  avg_fid: number | null;
  avg_cls: number | null;
  good_lcp_pct: number | null;
  good_fid_pct: number | null;
  good_cls_pct: number | null;
}

interface ScrollDepth {
  depths: Array<{ depth: string; percentage: number }>;
}

interface GeoPoint {
  country: string | null;
  country_code: string | null;
  count: number;
  percentage: number;
}

interface RageClick {
  target: string | null;
  count: number;
  avg_clicks: number;
}

interface JourneyData {
  top_pages: Array<{ url: string; views: number; bounce_rate: number }>;
  top_exit_pages: Array<{ url: string; views: number; bounce_rate: number }>;
}

interface ClickPoint {
  x: number;
  y: number;
  count: number;
}

// Helpers
function getVitalStatus(metric: string, value: number | null): 'good' | 'needs-improvement' | 'poor' {
  if (value === null) return 'needs-improvement';

  switch (metric) {
    case 'lcp':
      return value < 2500 ? 'good' : value < 4000 ? 'needs-improvement' : 'poor';
    case 'fid':
      return value < 100 ? 'good' : value < 300 ? 'needs-improvement' : 'poor';
    case 'cls':
      return value < 0.1 ? 'good' : value < 0.25 ? 'needs-improvement' : 'poor';
    default:
      return 'needs-improvement';
  }
}

function formatMs(ms: number | null): string {
  if (ms === null) return '-';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url.length > 40 ? url.slice(0, 40) + '...' : url;
  }
}

// Country code to flag emoji
function getFlag(code: string | null): string {
  if (!code || code.length !== 2) return '🌍';
  const codePoints = code.toUpperCase().split('').map(c => 127397 + c.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

export default function InsightsPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [vitals, setVitals] = useState<WebVitals | null>(null);
  const [scrollDepth, setScrollDepth] = useState<ScrollDepth | null>(null);
  const [geo, setGeo] = useState<GeoPoint[]>([]);
  const [rageClicks, setRageClicks] = useState<RageClick[]>([]);
  const [journey, setJourney] = useState<JourneyData | null>(null);
  const [heatmap, setHeatmap] = useState<ClickPoint[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Array<{ id: string; user_identifier: string | null; start_time: string }>>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [vitalsData, scrollData, geoData, rageData, journeyData, heatmapData] = await Promise.all([
        api.getWebVitals(projectId, 7).catch(() => null),
        api.getScrollDepth(projectId, 7).catch(() => null),
        api.getGeoDistribution(projectId, 7).catch(() => []),
        api.getRageClicks(projectId, 7).catch(() => []),
        api.getJourney(projectId, 7).catch(() => null),
        api.getHeatmap(projectId, 7).catch(() => []),
      ]);

      setVitals(vitalsData);
      setScrollDepth(scrollData);
      setGeo(geoData);
      setRageClicks(rageData);
      setJourney(journeyData);
      setHeatmap(heatmapData);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    try {
      const results = await api.searchSessions(projectId, searchQuery, 10);
      setSearchResults(results);
    } catch {
      setSearchResults([]);
    }
  };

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
          {/* Search */}
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--t-text-faint)" }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                placeholder="Search by user ID..."
                className="pl-9 pr-4 py-2 rounded-lg text-[13px] w-64 outline-none"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Search Results */}
      {searchResults.length > 0 && (
        <div className="mb-6 rounded-xl p-4" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
          <h3 className="text-[12px] font-medium uppercase tracking-wider mb-3" style={{ color: "var(--t-text-muted)" }}>
            Search Results
          </h3>
          <div className="space-y-2">
            {searchResults.map((r) => (
              <Link
                key={r.id}
                href={`/sessions/${r.id}`}
                className="flex items-center justify-between p-2 rounded-lg transition-colors"
                style={{ backgroundColor: "var(--t-well-bg)" }}
              >
                <span className="text-[13px] font-mono" style={{ color: "var(--t-text)" }}>{r.user_identifier || r.id.slice(0, 8)}</span>
                <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{new Date(r.start_time).toLocaleString()}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-xl p-5 animate-pulse h-64" style={{ backgroundColor: "var(--t-panel-bg)" }} />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Core Web Vitals */}
          <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
            <div className="flex items-center gap-2 mb-4">
              <Gauge className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
              <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                Core Web Vitals
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-4">
              {[
                { key: 'lcp', label: 'LCP', value: vitals?.avg_lcp, unit: '', desc: 'Largest Contentful Paint' },
                { key: 'fid', label: 'FID', value: vitals?.avg_fid, unit: '', desc: 'First Input Delay' },
                { key: 'cls', label: 'CLS', value: vitals?.avg_cls, unit: '', desc: 'Cumulative Layout Shift' },
              ].map((v) => {
                const status = getVitalStatus(v.key, v.value ?? null);
                const statusColor = status === 'good' ? '#22c55e' : status === 'poor' ? '#ef4444' : '#f59e0b';
                return (
                  <div key={v.key} className="p-4 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-medium" style={{ color: "var(--t-text-muted)" }}>{v.label}</span>
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: statusColor }} />
                    </div>
                    <p className="text-[24px] font-bold" style={{ color: "var(--t-text)" }}>
                      {v.key === 'cls' ? (v.value?.toFixed(3) || '-') : formatMs(v.value ?? null)}
                    </p>
                    <p className="text-[10px] mt-1" style={{ color: "var(--t-text-faint)" }}>{v.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Scroll Depth */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <ScrollText className="w-4 h-4" style={{ color: "#3b82f6" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Scroll Depth
                </h3>
              </div>
              {scrollDepth && scrollDepth.depths.length > 0 ? (
                <div className="space-y-3">
                  {scrollDepth.depths.map((d) => (
                    <div key={d.depth}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[12px]" style={{ color: "var(--t-text)" }}>{d.depth}</span>
                        <span className="text-[12px] font-medium" style={{ color: "var(--t-text)" }}>{d.percentage.toFixed(1)}%</span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${d.percentage}%`, background: "linear-gradient(90deg, #3b82f6, #8b5cf6)" }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>No scroll data yet</p>
              )}
            </div>

            {/* Geo Distribution */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Globe2 className="w-4 h-4" style={{ color: "#22c55e" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Top Countries
                </h3>
              </div>
              {geo.length > 0 ? (
                <div className="space-y-2">
                  {geo.slice(0, 6).map((g, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{getFlag(g.country_code)}</span>
                        <span className="text-[13px]" style={{ color: "var(--t-text)" }}>{g.country || 'Unknown'}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>{g.count} sessions</span>
                        <span className="text-[11px] px-2 py-0.5 rounded" style={{ backgroundColor: "rgba(34,197,94,0.1)", color: "#22c55e" }}>
                          {g.percentage.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>No geo data yet</p>
              )}
            </div>

            {/* Rage Clicks */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4" style={{ color: "#ef4444" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Rage Clicks (Frustration)
                </h3>
              </div>
              {rageClicks.length > 0 ? (
                <div className="space-y-2">
                  {rageClicks.slice(0, 5).map((r, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <span className="text-[12px] font-mono truncate max-w-[200px]" style={{ color: "var(--t-text)" }}>
                        {r.target || 'Unknown element'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{r.avg_clicks.toFixed(1)} avg clicks</span>
                        <span className="text-[11px] px-2 py-0.5 rounded font-medium" style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444" }}>
                          {r.count}x
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>No rage clicks detected</p>
              )}
            </div>

            {/* Top Pages */}
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Route className="w-4 h-4" style={{ color: "#8b5cf6" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Top Pages
                </h3>
              </div>
              {journey && journey.top_pages.length > 0 ? (
                <div className="space-y-2">
                  {journey.top_pages.slice(0, 5).map((p, i) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                      <span className="text-[12px] truncate max-w-[200px]" style={{ color: "var(--t-text)" }}>
                        {formatUrl(p.url)}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{p.views} views</span>
                        <span className="text-[11px]" style={{ color: p.bounce_rate > 50 ? "#ef4444" : "var(--t-text-faint)" }}>
                          {p.bounce_rate.toFixed(0)}% bounce
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>No page data yet</p>
              )}
            </div>
          </div>

          {/* Click Heatmap Visualization */}
          <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
            <div className="flex items-center gap-2 mb-4">
              <MousePointerClick className="w-4 h-4" style={{ color: "#f59e0b" }} />
              <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                Click Heatmap ({heatmap.length} clicks)
              </h3>
            </div>
            {heatmap.length > 0 ? (
              <div className="relative h-64 rounded-lg overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                <svg className="w-full h-full" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid meet">
                  {heatmap.map((p, i) => (
                    <circle
                      key={i}
                      cx={p.x}
                      cy={p.y}
                      r={Math.min(20, 5 + p.count * 2)}
                      fill={`rgba(239, 68, 68, ${Math.min(0.8, 0.2 + p.count * 0.1)})`}
                    />
                  ))}
                </svg>
                <div className="absolute bottom-2 left-2 flex items-center gap-2 text-[10px]" style={{ color: "var(--t-text-faint)" }}>
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "rgba(239,68,68,0.3)" }} /> Few clicks
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "rgba(239,68,68,0.8)" }} /> Many clicks
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>No click data yet</p>
            )}
          </div>

          {/* Drop-off Analysis */}
          {journey && journey.top_exit_pages.length > 0 && (
            <div className="rounded-xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
              <div className="flex items-center gap-2 mb-4">
                <TrendingDown className="w-4 h-4" style={{ color: "#ef4444" }} />
                <h3 className="text-[12px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                  Top Exit Pages (Where Users Drop Off)
                </h3>
              </div>
              <div className="space-y-2">
                {journey.top_exit_pages.slice(0, 5).map((p, i) => (
                  <div key={i} className="flex items-center justify-between p-3 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-medium" style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444" }}>
                        {i + 1}
                      </span>
                      <span className="text-[13px]" style={{ color: "var(--t-text)" }}>{formatUrl(p.url)}</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>{p.views} exits</span>
                      <div className="w-24 h-2 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-panel-bg)" }}>
                        <div className="h-full rounded-full" style={{ width: `${p.bounce_rate}%`, backgroundColor: "#ef4444" }} />
                      </div>
                      <span className="text-[12px] font-medium w-12 text-right" style={{ color: "#ef4444" }}>
                        {p.bounce_rate.toFixed(0)}%
                      </span>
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
