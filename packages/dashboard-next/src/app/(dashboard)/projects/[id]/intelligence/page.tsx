"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import type {
  BucketRow,
  IntelligenceOverview,
  Outcome,
  UnderstandingRow,
} from "@/lib/types";
import {
  ArrowLeft,
  Brain,
  Gauge,
  Stack,
  ChartBar,
  Warning,
  CaretRight,
  Lightning,
  Sparkle,
  Gear,
  FilePdf,
  ArrowClockwise,
} from "@phosphor-icons/react";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
};

function fmtN(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString();
}

function fmtScore(n: number | null | undefined) {
  if (n == null) return "—";
  return `${(n * 100).toFixed(0)}%`;
}

function Sk({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded ${className}`}
      style={{ backgroundColor: "var(--t-skeleton)" }}
    />
  );
}

// ─────────────────────────────────────────────
// Color helpers — outcomes + intents
// ─────────────────────────────────────────────
function outcomeColor(o: Outcome): string {
  switch (o) {
    case "success":
      return "#22c55e";
    case "dropoff":
      return "#f59e0b";
    case "technical_failure":
      return "#ef4444";
    case "rage_abandon":
      return "#dc2626";
    case "bounce":
      return "#64748b";
    case "in_progress":
      return "#3b82f6";
  }
}

function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  const color = outcomeColor(outcome);
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider"
      style={{
        color,
        backgroundColor: `${color}18`,
        border: `1px solid ${color}40`,
      }}
    >
      {outcome.replace(/_/g, " ")}
    </span>
  );
}

function IntentBadge({ label, kind }: { label: string; kind: string }) {
  const isConfigured = kind === "configured";
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider"
      style={{
        color: isConfigured ? "var(--t-glow)" : "var(--t-text-muted)",
        backgroundColor: isConfigured ? "rgba(167,139,250,0.1)" : "var(--t-well-bg)",
        border: `1px solid ${isConfigured ? "rgba(167,139,250,0.3)" : "var(--t-panel-border)"}`,
      }}
    >
      {isConfigured && <Sparkle weight="fill" size={8} />}
      {label}
    </span>
  );
}

// ─────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────
export default function IntelligencePage() {
  const { id: projectId } = useParams<{ id: string }>();
  const [overview, setOverview] = useState<IntelligenceOverview | null>(null);
  const [buckets, setBuckets] = useState<BucketRow[] | null>(null);
  const [sessions, setSessions] = useState<UnderstandingRow[] | null>(null);
  const [bucketSort, setBucketSort] = useState<"size" | "value" | "friction" | "recent">("value");
  const [error, setError] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [reclassifying, setReclassifying] = useState(false);
  const [reclassifyMsg, setReclassifyMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;

    (async () => {
      try {
        const [ov, bs, us] = await Promise.all([
          api.getIntelligenceOverview(projectId),
          api.listBuckets(projectId, { sort: bucketSort, limit: 15 }),
          api.listUnderstandings(projectId, { sort: "friction", limit: 10 }),
        ]);
        if (cancelled) return;
        setOverview(ov);
        setBuckets(bs);
        setSessions(us);
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId, bucketSort]);

  const loading = overview === null;

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      {/* ── Header ── */}
      <div className="flex items-center justify-between gap-3 flex-wrap shrink-0 mb-3 md:mb-4">
        <div className="flex items-center gap-3">
          <Link
            href={`/projects/${projectId}`}
            className="w-9 h-9 rounded-xl flex items-center justify-center transition-colors"
            style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-panel-border)" }}
            title="Back to project"
          >
            <ArrowLeft weight="duotone" size={16} />
          </Link>
          <div>
            <h1 className="text-[18px] font-semibold flex items-center gap-2" style={mono}>
              <Brain weight="duotone" size={20} style={{ color: "var(--t-glow)" }} />
              Intelligence
            </h1>
            <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
              What your users were trying to do — and what happened
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              if (!projectId || reclassifying) return;
              setReclassifying(true);
              setReclassifyMsg(null);
              try {
                const res = await api.reclassifyAll(projectId);
                setReclassifyMsg(`${res.reset} sessions queued for reclassification`);
                // Refresh data after a short delay
                setTimeout(() => window.location.reload(), 3000);
              } catch (e: unknown) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setReclassifying(false);
              }
            }}
            disabled={reclassifying}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-60"
            style={{
              color: "var(--t-text-muted)",
              border: "1px solid var(--t-panel-border)",
            }}
            title="Reprocess all sessions with updated classification rules"
          >
            <ArrowClockwise
              weight="duotone"
              size={14}
              className={reclassifying ? "animate-spin" : ""}
            />
            {reclassifying ? "Reclassifying…" : reclassifyMsg || "Reclassify"}
          </button>
          <button
            onClick={async () => {
              if (!projectId || downloadingPdf) return;
              setDownloadingPdf(true);
              try {
                const blob = await api.downloadIntelligenceReport(projectId, 30);
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                const stamp = new Date().toISOString().slice(0, 10);
                a.href = url;
                a.download = `galacha-intelligence-${stamp}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              } catch (e: unknown) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setDownloadingPdf(false);
              }
            }}
            disabled={downloadingPdf}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-60"
            style={{
              color: "#fff",
              background:
                "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
            }}
            title="Generate and download the full intelligence PDF"
          >
            <FilePdf weight="duotone" size={14} />
            {downloadingPdf ? "Generating…" : "Download PDF"}
          </button>
          <Link
            href={`/projects/${projectId}/intelligence/flows`}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-medium transition-colors"
            style={{
              color: "var(--t-text-muted)",
              border: "1px solid var(--t-panel-border)",
            }}
          >
            <Brain weight="duotone" size={14} />
            Page intelligence
          </Link>
          <Link
            href={`/projects/${projectId}/intelligence/config`}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-medium transition-colors"
            style={{
              color: "var(--t-text-muted)",
              border: "1px solid var(--t-panel-border)",
            }}
          >
            <Gear weight="duotone" size={14} />
            Intent rules
          </Link>
        </div>
      </div>

      {error && (
        <div
          className="rounded-xl p-4 text-[12px] shrink-0 mb-3"
          style={{
            backgroundColor: "rgba(239,68,68,0.08)",
            border: "1px solid rgba(239,68,68,0.3)",
            color: "#ef4444",
          }}
        >
          <Warning weight="duotone" className="inline mr-1" size={14} />
          {error}
        </div>
      )}

      {/* ── KPI row — same rhythm as the admin dashboard ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4 shrink-0">
        <KpiCard
          label="Classified"
          sub="sessions"
          value={loading ? "—" : fmtN(overview!.totals.sessions_classified)}
          icon={Stack}
          loading={loading}
        />
        <KpiCard
          label="Unique Buckets"
          sub="behavior patterns"
          value={loading ? "—" : fmtN(overview!.totals.unique_buckets)}
          icon={ChartBar}
          loading={loading}
          accent="#3b82f6"
        />
        <KpiCard
          label="Avg Value"
          sub="business impact"
          value={loading ? "—" : fmtScore(overview!.totals.avg_value_score)}
          icon={Gauge}
          loading={loading}
          accent="#22c55e"
        />
        <KpiCard
          label="Avg Friction"
          sub="user pain"
          value={loading ? "—" : fmtScore(overview!.totals.avg_friction_score)}
          icon={Warning}
          loading={loading}
          accent="#f59e0b"
        />
        <KpiCard
          label="LLM Covered"
          sub={loading ? "" : `${overview!.bucket_count} buckets`}
          value={
            loading
              ? "—"
              : `${overview!.llm_covered_bucket_count}/${overview!.bucket_count}`
          }
          icon={Sparkle}
          loading={loading}
          accent="var(--t-glow)"
        />
      </div>

      {/* ── Main grid — admin rhythm: 5 / 4 / 3 with internal scroll ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 md:gap-5 mt-4 md:mt-5 lg:flex-1 lg:min-h-0">

        {/* Col 1 (5/12): Behavior buckets — scrollable list */}
        <div
          className="lg:col-span-5 rounded-2xl p-4 md:p-5 flex flex-col h-[380px] md:h-[440px] lg:h-auto lg:flex-1 min-h-0"
          style={panel}
        >
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2 shrink-0">
            <h3
              className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider flex items-center gap-2"
              style={{ color: "var(--t-text-muted)" }}
            >
              <Stack weight="duotone" size={14} />
              Behavior buckets
            </h3>
            <div className="flex gap-1">
              {(["value", "size", "friction", "recent"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setBucketSort(s)}
                  className="text-[10px] px-2 py-1 rounded transition-colors capitalize"
                  style={{
                    color:
                      bucketSort === s ? "var(--t-glow)" : "var(--t-text-faint)",
                    backgroundColor:
                      bucketSort === s ? "var(--t-well-bg)" : "transparent",
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
            {loading && (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Sk key={i} className="h-14" />
                ))}
              </div>
            )}

            {!loading && buckets && buckets.length === 0 && (
              <div className="text-center py-10 text-[12px]" style={{ color: "var(--t-text-faint)" }}>
                No buckets yet. Once the worker processes recent sessions they will appear here.
              </div>
            )}

            {!loading && buckets && buckets.length > 0 && (
              <div className="space-y-1.5">
                {buckets.map((b) => (
                  <Link
                    key={b.bucket_fingerprint}
                    href={`/projects/${projectId}/intelligence/buckets/${b.bucket_fingerprint}`}
                    className="block rounded-lg p-3 transition-colors"
                    style={{
                      backgroundColor: "var(--t-well-bg)",
                      border: "1px solid var(--t-panel-border)",
                    }}
                    onMouseEnter={(e) =>
                      (e.currentTarget.style.borderColor = "var(--t-glow)")
                    }
                    onMouseLeave={(e) =>
                      (e.currentTarget.style.borderColor = "var(--t-panel-border)")
                    }
                  >
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          <IntentBadge label={b.intent_label} kind="configured-or-generic" />
                          <OutcomeBadge outcome={b.outcome} />
                          <span
                            className="text-[9px] uppercase"
                            style={{ color: "var(--t-text-faint)" }}
                          >
                            {b.device_class} · {b.network_quality}
                          </span>
                        </div>
                        <p
                          className="text-[11px] leading-snug line-clamp-2"
                          style={{ color: "var(--t-text)" }}
                        >
                          {b.llm_narrative || `${b.bucket_label} — no narrative yet`}
                        </p>
                        {b.llm_recommended_fix && (
                          <p
                            className="text-[10px] mt-1 leading-snug line-clamp-1 flex items-start gap-1"
                            style={{ color: "var(--t-glow)" }}
                          >
                            <Lightning weight="fill" size={9} className="mt-0.5 shrink-0" />
                            <span className="truncate">{b.llm_recommended_fix}</span>
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <div
                          className="text-[13px] font-semibold"
                          style={{ color: "var(--t-text)" }}
                        >
                          {fmtN(b.sample_size)}
                        </div>
                        <div
                          className="text-[9px]"
                          style={{ color: "var(--t-text-faint)" }}
                        >
                          sessions
                        </div>
                        <div className="flex gap-2 mt-1 text-[9px]">
                          <span style={{ color: "#22c55e" }}>
                            V {fmtScore(b.avg_value_score)}
                          </span>
                          <span style={{ color: "#f59e0b" }}>
                            F {fmtScore(b.avg_friction_score)}
                          </span>
                        </div>
                      </div>
                      <CaretRight
                        weight="duotone"
                        size={14}
                        className="shrink-0 mt-1"
                        style={{ color: "var(--t-text-faint)" }}
                      />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Col 2 (4/12): Intent × Outcome (top) + Top friction (bottom) — both scroll internally */}
        <div className="lg:col-span-4 flex flex-col gap-4 md:gap-5 min-h-0">
          {/* Intent / outcome matrix */}
          <div
            className="rounded-2xl p-4 md:p-5 flex flex-col h-[240px] md:h-[260px] lg:h-auto lg:flex-1 min-h-0"
            style={panel}
          >
            <h3
              className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 shrink-0 flex items-center gap-2"
              style={{ color: "var(--t-text-muted)" }}
            >
              <ChartBar weight="duotone" size={14} />
              Intent × Outcome
            </h3>
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {loading ? (
                <div className="space-y-2">
                  {Array.from({ length: 6 }).map((_, i) => <Sk key={i} className="h-5 w-full" />)}
                </div>
              ) : overview!.by_intent_outcome.length === 0 ? (
                <div className="text-[11px] py-4 text-center" style={{ color: "var(--t-text-faint)" }}>
                  no data
                </div>
              ) : (
                <div className="space-y-1">
                  {overview!.by_intent_outcome.map((row, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2 py-1"
                    >
                      <span
                        className="text-[10px] flex-1 truncate"
                        style={{ color: "var(--t-text)" }}
                      >
                        {row.intent_label}
                      </span>
                      <OutcomeBadge outcome={row.outcome} />
                      <span
                        className="text-[11px] font-semibold w-10 text-right tabular-nums"
                        style={{ color: "var(--t-text)" }}
                      >
                        {fmtN(row.count)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Top friction tags */}
          <div
            className="rounded-2xl p-4 md:p-5 flex flex-col h-[200px] md:h-[220px] lg:h-auto lg:flex-1 min-h-0"
            style={panel}
          >
            <h3
              className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 shrink-0 flex items-center gap-2"
              style={{ color: "var(--t-text-muted)" }}
            >
              <Warning weight="duotone" size={14} />
              Top friction
            </h3>
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {loading ? (
                <div className="space-y-2">
                  {Array.from({ length: 6 }).map((_, i) => <Sk key={i} className="h-4 w-full" />)}
                </div>
              ) : overview!.top_friction_tags.length === 0 ? (
                <div className="text-[11px] py-4 text-center" style={{ color: "var(--t-text-faint)" }}>
                  no friction — clean sessions
                </div>
              ) : (
                <div className="space-y-1.5">
                  {overview!.top_friction_tags.map((t) => (
                    <div key={t.tag} className="flex items-center gap-2">
                      <span
                        className="text-[10px] flex-1 font-mono truncate"
                        style={{ color: "var(--t-text)" }}
                      >
                        {t.tag}
                      </span>
                      <span
                        className="text-[11px] font-semibold tabular-nums"
                        style={{ color: "#f59e0b" }}
                      >
                        {fmtN(t.count)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Col 3 (3/12): High-friction sessions — scrollable list */}
        <div className="lg:col-span-3 flex flex-col min-h-0">
          <div
            className="rounded-2xl p-4 md:p-5 flex flex-col h-[380px] md:h-[440px] lg:h-auto lg:flex-1 min-h-0"
            style={panel}
          >
            <div className="flex items-center justify-between mb-3 shrink-0">
              <h3
                className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider flex items-center gap-2"
                style={{ color: "var(--t-text-muted)" }}
              >
                <Warning weight="duotone" size={14} style={{ color: "#f59e0b" }} />
                High friction
              </h3>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {loading && (
                <div className="space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Sk key={i} className="h-10" />
                  ))}
                </div>
              )}

              {!loading && sessions && sessions.length === 0 && (
                <div className="text-center py-6 text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                  No sessions classified yet.
                </div>
              )}

              {!loading && sessions && sessions.length > 0 && (
                <div className="space-y-1">
                  {sessions.map((u) => (
                    <Link
                      key={u.session_id}
                      href={`/sessions/${u.session_id}?autoplay=1`}
                      className="block rounded-lg px-2 py-2 transition-colors"
                      style={{ backgroundColor: "transparent" }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.backgroundColor = "var(--t-well-bg)")
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.backgroundColor = "transparent")
                      }
                    >
                      <div className="flex items-center gap-1 mb-0.5 flex-wrap">
                        <IntentBadge label={u.intent_label} kind={u.intent_kind} />
                        <OutcomeBadge outcome={u.outcome} />
                        <span
                          className="ml-auto text-[10px] tabular-nums"
                          style={{ color: "#f59e0b" }}
                        >
                          {fmtScore(u.friction_score)}
                        </span>
                      </div>
                      <p
                        className="text-[10px] leading-snug line-clamp-2"
                        style={{ color: "var(--t-text-muted)" }}
                      >
                        {u.narrative}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// KPI card — matches admin dashboard style
// ─────────────────────────────────────────────
function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  loading,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ComponentType<{ weight?: "fill" | "duotone" | "regular"; size?: number; style?: React.CSSProperties }>;
  loading: boolean;
  accent?: string;
}) {
  const color = accent || "var(--t-glow)";
  return (
    <div className="rounded-2xl p-4 md:p-5 flex flex-col" style={panel}>
      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center mb-3"
        style={{ backgroundColor: "var(--t-well-bg)" }}
      >
        <Icon weight="duotone" size={18} style={{ color }} />
      </div>
      {loading ? (
        <>
          <Sk className="h-7 w-14 rounded mb-1" />
          <Sk className="h-3 w-20 rounded" />
        </>
      ) : (
        <>
          <p
            className="text-[22px] font-semibold tabular-nums"
            style={{ ...mono, color: "var(--t-text)" }}
          >
            {value}
          </p>
          <p
            className="text-[12px] mt-0.5"
            style={{ color: "var(--t-text-muted)" }}
          >
            {sub || label}
          </p>
        </>
      )}
    </div>
  );
}
