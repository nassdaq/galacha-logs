"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import type { BucketDetail, Outcome } from "@/lib/types";
import {
  ArrowLeft,
  Brain,
  Sparkle,
  Lightning,
  Warning,
  Users,
  Monitor,
  DeviceMobile,
  DeviceTablet,
  WifiHigh,
  CaretRight,
  ArrowClockwise,
} from "@phosphor-icons/react";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
};

function fmtScore(n: number | null | undefined) {
  if (n == null) return "—";
  return `${(n * 100).toFixed(0)}%`;
}

function fmtN(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString();
}

function fmtAgo(s: string): string {
  const diff = Date.now() - new Date(s).getTime();
  const m = Math.floor(diff / 60000);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (h < 24) return `${h}h ago`;
  return `${d}d ago`;
}

function outcomeColor(o: Outcome): string {
  switch (o) {
    case "success": return "#22c55e";
    case "dropoff": return "#f59e0b";
    case "technical_failure": return "#ef4444";
    case "rage_abandon": return "#dc2626";
    case "bounce": return "#64748b";
    case "in_progress": return "#3b82f6";
  }
}

function DeviceIcon({ device, size = 14 }: { device: string; size?: number }) {
  const style = { color: "var(--t-glow)" };
  if (device === "mobile") return <DeviceMobile weight="duotone" size={size} style={style} />;
  if (device === "tablet") return <DeviceTablet weight="duotone" size={size} style={style} />;
  return <Monitor weight="duotone" size={size} style={style} />;
}

function Sk({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded ${className}`} style={{ backgroundColor: "var(--t-skeleton)" }} />;
}

export default function BucketDetailPage() {
  const params = useParams<{ id: string; fingerprint: string }>();
  const projectId = params.id;
  const fingerprint = params.fingerprint;

  const [data, setData] = useState<BucketDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId || !fingerprint) return;
    let cancelled = false;
    (async () => {
      try {
        const d = await api.getBucket(projectId, fingerprint);
        if (!cancelled) setData(d);
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, fingerprint]);

  async function regenerate() {
    if (!projectId || !fingerprint) return;
    setRegenerating(true);
    setRegenError(null);
    try {
      await api.regenerateBucket(projectId, fingerprint);
      const d = await api.getBucket(projectId, fingerprint);
      setData(d);
    } catch (e: unknown) {
      setRegenError(e instanceof Error ? e.message : String(e));
    } finally {
      setRegenerating(false);
    }
  }

  if (error) {
    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
        <div
          className="rounded-xl p-4 text-[12px]"
          style={{
            backgroundColor: "rgba(239,68,68,0.08)",
            border: "1px solid rgba(239,68,68,0.3)",
            color: "#ef4444",
          }}
        >
          <Warning weight="duotone" className="inline mr-1" size={14} />
          {error}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto space-y-4">
        <Sk className="h-8 w-40" />
        <Sk className="h-32" />
        <Sk className="h-64" />
      </div>
    );
  }

  const b = data.bucket;
  const oColor = outcomeColor(b.outcome);

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0 overflow-y-auto space-y-4 md:space-y-5">
      {/* ── Header ── */}
      <div className="flex items-center gap-3">
        <Link
          href={`/projects/${projectId}/intelligence`}
          className="w-9 h-9 rounded-xl flex items-center justify-center"
          style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-panel-border)" }}
        >
          <ArrowLeft weight="duotone" size={16} />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-[16px] font-semibold flex items-center gap-2" style={mono}>
            <Brain weight="duotone" size={18} style={{ color: "var(--t-glow)" }} />
            Bucket <span className="font-mono text-[12px]" style={{ color: "var(--t-text-faint)" }}>{b.bucket_fingerprint}</span>
          </h1>
          <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{b.bucket_label}</p>
        </div>
      </div>

      {/* ── Hero: intent + outcome + device + metrics ── */}
      <div className="rounded-2xl p-4 md:p-5" style={panel}>
        <h3
          className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 flex items-center gap-2"
          style={{ color: "var(--t-text-muted)" }}
        >
          <Brain weight="duotone" size={14} />
          Bucket summary
        </h3>
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider px-2 py-1 rounded"
            style={{
              color: "var(--t-glow)",
              backgroundColor: "rgba(167,139,250,0.1)",
              border: "1px solid rgba(167,139,250,0.3)",
            }}
          >
            {b.intent_label}
          </span>
          <span
            className="text-[11px] font-semibold uppercase tracking-wider px-2 py-1 rounded"
            style={{
              color: oColor,
              backgroundColor: `${oColor}18`,
              border: `1px solid ${oColor}40`,
            }}
          >
            {b.outcome.replace(/_/g, " ")}
          </span>
          <span className="flex items-center gap-1 text-[11px]" style={{ color: "var(--t-text-muted)" }}>
            <DeviceIcon device={b.device_class} />
            {b.device_class}
          </span>
          <span className="flex items-center gap-1 text-[11px]" style={{ color: "var(--t-text-muted)" }}>
            <WifiHigh weight="duotone" size={14} style={{ color: "var(--t-glow)" }} />
            {b.network_quality}
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          <Metric label="Sessions" value={fmtN(b.sample_size)} icon={Users} />
          <Metric label="Avg Value" value={fmtScore(b.avg_value_score)} color="#22c55e" icon={Sparkle} />
          <Metric label="Avg Friction" value={fmtScore(b.avg_friction_score)} color="#f59e0b" icon={Warning} />
          <Metric label="First Seen" value={fmtAgo(b.first_seen_at)} color="#64748b" icon={Users} />
        </div>
      </div>

      {/* ── LLM narrative block ── */}
      {(b.llm_narrative || b.llm_hypothesis || b.llm_recommended_fix) ? (
        <div className="rounded-2xl p-4 md:p-5" style={{ ...panel, borderColor: "rgba(167,139,250,0.3)" }}>
          <div className="flex items-center gap-2 mb-3">
            <Sparkle weight="fill" size={14} style={{ color: "var(--t-glow)" }} />
            <span
              className="text-[10px] uppercase tracking-wider font-semibold"
              style={{ color: "var(--t-glow)" }}
            >
              AI Analysis
            </span>
            {b.llm_model && (
              <span
                className="text-[9px] px-1.5 py-0.5 rounded font-mono"
                style={{ color: "var(--t-text-faint)", backgroundColor: "var(--t-well-bg)" }}
              >
                {b.llm_model}
              </span>
            )}
            <button
              onClick={regenerate}
              disabled={regenerating}
              className="ml-auto flex items-center gap-1 text-[10px] px-2 py-1 rounded transition-colors disabled:opacity-50"
              style={{
                color: "var(--t-glow)",
                border: "1px solid rgba(167,139,250,0.3)",
              }}
              title="Rerun the LLM for this bucket"
            >
              <ArrowClockwise
                weight="duotone"
                size={11}
                className={regenerating ? "animate-spin" : ""}
              />
              {regenerating ? "Regenerating…" : "Regenerate"}
            </button>
          </div>

          {b.llm_narrative && (
            <div className="mb-3">
              <p className="text-[10px] uppercase mb-1" style={{ color: "var(--t-text-faint)" }}>Narrative</p>
              <p className="text-[13px] leading-relaxed" style={{ color: "var(--t-text)" }}>
                {b.llm_narrative}
              </p>
            </div>
          )}

          {b.llm_hypothesis && (
            <div className="mb-3">
              <p className="text-[10px] uppercase mb-1 flex items-center gap-1" style={{ color: "var(--t-text-faint)" }}>
                <Warning weight="duotone" size={10} />
                Root cause hypothesis
              </p>
              <p className="text-[12px] leading-relaxed" style={{ color: "var(--t-text-muted)" }}>
                {b.llm_hypothesis}
              </p>
            </div>
          )}

          {b.llm_recommended_fix && (
            <div>
              <p className="text-[10px] uppercase mb-1 flex items-center gap-1" style={{ color: "var(--t-glow)" }}>
                <Lightning weight="fill" size={10} />
                Recommended fix
              </p>
              <p className="text-[12px] leading-relaxed" style={{ color: "var(--t-text)" }}>
                {b.llm_recommended_fix}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl p-4 md:p-5 text-center" style={panel}>
          <h3
            className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider mb-3 flex items-center justify-center gap-2"
            style={{ color: "var(--t-text-muted)" }}
          >
            <Sparkle weight="duotone" size={14} />
            AI Analysis
          </h3>
          <Sparkle weight="duotone" size={24} className="mx-auto mb-2" style={{ color: "var(--t-text-faint)" }} />
          <p className="text-[11px] mb-3" style={{ color: "var(--t-text-faint)" }}>
            No LLM narrative cached for this bucket yet. The worker backfills existing buckets
            automatically, or you can trigger one now.
          </p>
          <button
            onClick={regenerate}
            disabled={regenerating}
            className="inline-flex items-center gap-1.5 text-[11px] px-3 py-1.5 rounded transition-colors disabled:opacity-50"
            style={{
              color: "#fff",
              background:
                "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
            }}
          >
            <ArrowClockwise
              weight="duotone"
              size={12}
              className={regenerating ? "animate-spin" : ""}
            />
            {regenerating ? "Generating…" : "Generate AI analysis"}
          </button>
          {regenError && (
            <p className="text-[10px] mt-2" style={{ color: "#ef4444" }}>
              {regenError}
            </p>
          )}
        </div>
      )}

      {/* ── Sample sessions list ── */}
      <div className="rounded-2xl p-4 md:p-5" style={panel}>
        <div className="flex items-center justify-between mb-3">
          <h3
            className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider flex items-center gap-2"
            style={{ color: "var(--t-text-muted)" }}
          >
            <Users weight="duotone" size={14} />
            Sessions in this bucket ({data.sessions.length})
          </h3>
          {b.representative_session_id && (
            <Link
              href={`/sessions/${b.representative_session_id}?autoplay=1`}
              className="text-[10px]"
              style={{ color: "var(--t-glow)" }}
            >
              play representative →
            </Link>
          )}
        </div>

        {data.sessions.length === 0 ? (
          <div className="text-center py-6 text-[11px]" style={{ color: "var(--t-text-faint)" }}>
            No sessions in this bucket yet.
          </div>
        ) : (
          <div className="space-y-1">
            {data.sessions.map((s) => (
              <Link
                key={s.session_id}
                href={`/sessions/${s.session_id}?autoplay=1`}
                className="flex items-start gap-3 rounded-lg px-3 py-2 transition-colors"
                style={{ backgroundColor: "transparent" }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--t-well-bg)")}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                    <span
                      className="text-[10px] font-mono"
                      style={{ color: "var(--t-text-faint)" }}
                    >
                      {s.session_id.slice(0, 8)}
                    </span>
                    <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>
                      {fmtAgo(s.computed_at)}
                    </span>
                    {s.friction_tags.slice(0, 3).map((t) => (
                      <span
                        key={t}
                        className="text-[9px] px-1 py-0.5 rounded font-mono"
                        style={{
                          color: "#f59e0b",
                          backgroundColor: "rgba(245,158,11,0.08)",
                        }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                  <p
                    className="text-[11px] leading-snug line-clamp-1"
                    style={{ color: "var(--t-text-muted)" }}
                  >
                    {s.narrative}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[10px] tabular-nums" style={{ color: "#22c55e" }}>
                    V {fmtScore(s.value_score)}
                  </div>
                  <div className="text-[10px] tabular-nums" style={{ color: "#f59e0b" }}>
                    F {fmtScore(s.friction_score)}
                  </div>
                </div>
                <CaretRight
                  weight="duotone"
                  size={14}
                  style={{ color: "var(--t-text-faint)" }}
                  className="mt-1 shrink-0"
                />
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  color,
  icon: Icon,
}: {
  label: string;
  value: string;
  color?: string;
  icon?: React.ComponentType<{ weight?: "fill" | "duotone" | "regular"; size?: number; style?: React.CSSProperties }>;
}) {
  const c = color || "var(--t-glow)";
  return (
    <div
      className="rounded-2xl p-4 md:p-5 flex flex-col"
      style={{
        backgroundColor: "var(--t-panel-bg)",
        border: "1px solid var(--t-panel-border)",
      }}
    >
      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center mb-3"
        style={{ backgroundColor: "var(--t-well-bg)" }}
      >
        {Icon && <Icon weight="duotone" size={18} style={{ color: c }} />}
      </div>
      <p className="text-[22px] font-semibold tabular-nums" style={{ ...mono, color: "var(--t-text)" }}>
        {value}
      </p>
      <p className="text-[12px] mt-0.5" style={{ color: "var(--t-text-muted)" }}>
        {label}
      </p>
    </div>
  );
}
