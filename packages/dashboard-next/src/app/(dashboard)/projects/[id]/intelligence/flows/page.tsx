"use client";

/**
 * Page intelligence — per-page intent + outcome + friction analysis.
 *
 * Replaces the old "Discovered flows" view. Instead of guessing
 * multi-page user journeys, we analyse what users TRY to do on each
 * specific page (intent), whether they succeed (outcome), and what
 * gets in their way (friction).
 */

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import {
  ArrowLeft,
  Brain,
  Warning,
  Lightning,
  Users,
  TrendDown,
  Target,
  Lock,
  PencilSimple,
  Eye,
  Stack,
  Compass,
  CheckCircle,
  WarningCircle,
} from "@phosphor-icons/react";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
};

interface PageRow {
  template: string;
  page_type: string;
  inferred_intent: string;
  total_visits: number;
  unique_sessions: number;
  entry_count: number;
  exit_count: number;
  exit_success_count: number;
  exit_failure_count: number;
  avg_dwell_ms: number;
  avg_clicks: number;
  avg_inputs: number;
  form_submit_rate: number;
  error_rate: number;
  rage_rate: number;
  api_error_rate: number;
  success_rate: number;
  friction_score: number;
  impact_score: number;
  friction_signals: string[];
  common_input_fields: string[];
  common_api_endpoints: string[];
  common_click_targets: string[];
}

type SortKey = "impact" | "friction" | "visits" | "success";

function fmtN(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString();
}

function fmtPct(n: number) {
  return `${(n * 100).toFixed(0)}%`;
}

function fmtMs(ms: number) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function shortenUrl(u: string): string {
  if (u.includes("://")) {
    const rest = u.split("://")[1] || u;
    const slash = rest.indexOf("/");
    return slash >= 0 ? rest.slice(slash) : rest;
  }
  return u;
}

// Page type → icon + color
const PAGE_TYPE_META: Record<string, { icon: React.ComponentType<{ weight?: "fill" | "duotone" | "regular"; size?: number; style?: React.CSSProperties }>; color: string; label: string }> = {
  auth: { icon: Lock, color: "#a78bfa", label: "Auth" },
  verification: { icon: WarningCircle, color: "#f59e0b", label: "Verification" },
  form: { icon: PencilSimple, color: "#3b82f6", label: "Form" },
  completion: { icon: CheckCircle, color: "#22c55e", label: "Completion" },
  workspace: { icon: Stack, color: "#06b6d4", label: "Workspace" },
  landing: { icon: Compass, color: "#a78bfa", label: "Landing" },
  browse: { icon: Eye, color: "#64748b", label: "Browse" },
  error_prone: { icon: Warning, color: "#ef4444", label: "Error-prone" },
  unknown: { icon: Eye, color: "#94a3b8", label: "Unknown" },
};

function Sk({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded ${className}`}
      style={{ backgroundColor: "var(--t-skeleton)" }}
    />
  );
}

export default function PageIntelligencePage() {
  const { id: projectId } = useParams<{ id: string }>();
  const [pages, setPages] = useState<PageRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("impact");

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    api
      .listPageIntelligence(projectId, { sort, limit: 60 })
      .then((p) => {
        if (!cancelled) setPages(p);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, sort]);

  const loading = pages === null;

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0 overflow-y-auto space-y-4 md:space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-3">
          <Link
            href={`/projects/${projectId}/intelligence`}
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-panel-border)" }}
          >
            <ArrowLeft weight="duotone" size={16} />
          </Link>
          <div>
            <h1 className="text-[18px] font-semibold flex items-center gap-2" style={mono}>
              <Target weight="duotone" size={20} style={{ color: "var(--t-glow)" }} />
              Page intelligence
            </h1>
            <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
              Each page analysed for intent, outcome, and friction — derived from real behaviour
            </p>
          </div>
        </div>

        {/* Sort selector */}
        <div className="flex gap-1 rounded-lg p-1" style={{ backgroundColor: "var(--t-well-bg)" }}>
          {(["impact", "friction", "visits", "success"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setSort(s)}
              className="px-2.5 py-1 rounded-md text-[10px] font-medium capitalize transition-all"
              style={
                sort === s
                  ? { background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }
                  : { color: "var(--t-text-muted)" }
              }
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          className="rounded-xl p-3 text-[12px] flex items-start gap-2 shrink-0"
          style={{
            backgroundColor: "rgba(239,68,68,0.08)",
            border: "1px solid rgba(239,68,68,0.3)",
            color: "#ef4444",
          }}
        >
          <Warning weight="duotone" size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Sk key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && pages && pages.length === 0 && (
        <div className="rounded-2xl p-8 text-center" style={panel}>
          <Target weight="duotone" size={40} className="mx-auto mb-3" style={{ color: "var(--t-text-faint)" }} />
          <p className="text-[13px] mb-1" style={{ color: "var(--t-text)" }}>
            No page intelligence yet
          </p>
          <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
            Page profiles are mined every 6 hours from session data. Once enough sessions are
            classified, pages will appear here ranked by impact.
          </p>
        </div>
      )}

      {!loading && pages && pages.length > 0 && (
        <div className="space-y-3">
          {pages.map((p) => (
            <PageCard key={p.template} page={p} />
          ))}
        </div>
      )}
    </div>
  );
}

function PageCard({ page }: { page: PageRow }) {
  const meta = PAGE_TYPE_META[page.page_type] ?? PAGE_TYPE_META.unknown;
  const Icon = meta.icon;
  const intentLabel = page.inferred_intent.replace(/_/g, " ");

  // Color based on friction severity
  const frictionColor =
    page.friction_score > 0.4 ? "#ef4444" : page.friction_score > 0.2 ? "#f59e0b" : "#22c55e";
  const successColor =
    page.success_rate > 0.6 ? "#22c55e" : page.success_rate > 0.3 ? "#f59e0b" : "#ef4444";

  return (
    <div className="rounded-2xl p-4 md:p-5" style={panel}>
      {/* Header row */}
      <div className="flex items-start justify-between gap-3 mb-3 flex-wrap">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${meta.color}15`, border: `1px solid ${meta.color}30` }}
          >
            <Icon weight="duotone" size={18} style={{ color: meta.color }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap mb-0.5">
              <span
                className="text-[14px] font-mono font-semibold truncate"
                style={{ color: "var(--t-text)" }}
              >
                {shortenUrl(page.template)}
              </span>
              <span
                className="text-[9px] px-1.5 py-0.5 rounded uppercase tracking-wider font-semibold"
                style={{
                  color: meta.color,
                  backgroundColor: `${meta.color}15`,
                  border: `1px solid ${meta.color}30`,
                }}
              >
                {meta.label}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] flex-wrap">
              <span
                className="flex items-center gap-1"
                style={{ color: "var(--t-text)" }}
              >
                <Target weight="duotone" size={11} style={{ color: "var(--t-glow)" }} />
                <strong>{intentLabel}</strong>
              </span>
              <span style={{ color: "var(--t-text-faint)" }}>·</span>
              <span style={{ color: "var(--t-text-muted)" }}>
                {fmtN(page.total_visits)} visits · {fmtN(page.unique_sessions)} sessions
              </span>
            </div>
          </div>
        </div>

        {/* Right-side metric badges */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right">
            <div className="text-[9px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>
              Success
            </div>
            <div className="text-[15px] font-bold tabular-nums" style={{ ...mono, color: successColor }}>
              {fmtPct(page.success_rate)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[9px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>
              Friction
            </div>
            <div className="text-[15px] font-bold tabular-nums" style={{ ...mono, color: frictionColor }}>
              {fmtPct(page.friction_score)}
            </div>
          </div>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3">
        <Stat label="Avg dwell" value={fmtMs(page.avg_dwell_ms)} />
        <Stat label="Clicks" value={page.avg_clicks.toFixed(1)} />
        <Stat label="Inputs" value={page.avg_inputs.toFixed(1)} />
        <Stat label="Submit rate" value={fmtPct(page.form_submit_rate)} />
        <Stat label="Entries" value={fmtN(page.entry_count)} />
      </div>

      {/* Friction signals */}
      {page.friction_signals.length > 0 && (
        <div
          className="rounded-lg px-3 py-2 mb-3 text-[11px] flex items-start gap-2 flex-wrap"
          style={{
            backgroundColor: "rgba(239,68,68,0.05)",
            border: "1px solid rgba(239,68,68,0.15)",
          }}
        >
          <Lightning weight="fill" size={11} style={{ color: "#ef4444" }} className="mt-0.5 shrink-0" />
          <span style={{ color: "var(--t-text-muted)" }}>What's wrong:</span>
          {page.friction_signals.map((s) => (
            <span
              key={s}
              className="text-[10px] px-1.5 py-0.5 rounded font-mono"
              style={{
                color: "#ef4444",
                backgroundColor: "rgba(239,68,68,0.08)",
                border: "1px solid rgba(239,68,68,0.2)",
              }}
            >
              {s}
            </span>
          ))}
        </div>
      )}

      {/* Common elements */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
        {page.common_input_fields.length > 0 && (
          <ElementList label="Input fields" items={page.common_input_fields.slice(0, 4)} color="var(--t-glow)" />
        )}
        {page.common_click_targets.length > 0 && (
          <ElementList label="Clicked" items={page.common_click_targets.slice(0, 4)} color="#3b82f6" />
        )}
        {page.common_api_endpoints.length > 0 && (
          <ElementList label="API calls" items={page.common_api_endpoints.slice(0, 4)} color="#22c55e" />
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="rounded-lg px-2.5 py-1.5"
      style={{
        backgroundColor: "var(--t-well-bg)",
        border: "1px solid var(--t-panel-border)",
      }}
    >
      <div className="text-[9px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>
        {label}
      </div>
      <div className="text-[12px] font-semibold tabular-nums" style={{ ...mono, color: "var(--t-text)" }}>
        {value}
      </div>
    </div>
  );
}

function ElementList({ label, items, color }: { label: string; items: string[]; color: string }) {
  return (
    <div
      className="rounded-lg px-3 py-2"
      style={{ backgroundColor: "var(--t-well-bg)", border: "1px solid var(--t-panel-border)" }}
    >
      <div className="text-[9px] uppercase tracking-wider mb-1" style={{ color: "var(--t-text-faint)" }}>
        {label}
      </div>
      <div className="flex flex-wrap gap-1">
        {items.map((item, i) => (
          <span
            key={`${item}-${i}`}
            className="text-[10px] px-1.5 py-0.5 rounded font-mono truncate max-w-[140px]"
            style={{
              color,
              backgroundColor: `${color === "var(--t-glow)" ? "rgba(167,139,250,0.08)" : `${color}10`}`,
              border: `1px solid ${color === "var(--t-glow)" ? "rgba(167,139,250,0.2)" : `${color}25`}`,
            }}
            title={item}
          >
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}
