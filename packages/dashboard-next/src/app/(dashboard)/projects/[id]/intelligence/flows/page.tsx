"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import {
  ArrowLeft,
  Brain,
  ArrowRight,
  Check,
  X,
  Warning,
  Lightning,
  Users,
  TrendDown,
  CaretRight,
  Path,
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

function fmtPct(n: number) {
  return `${(n * 100).toFixed(0)}%`;
}

function shortenUrl(u: string): string {
  if (u.includes("://")) {
    const rest = u.split("://")[1] || u;
    const slash = rest.indexOf("/");
    return slash >= 0 ? rest.slice(slash) : rest;
  }
  return u;
}

interface Flow {
  id: string;
  name: string;
  entry_templates: string[];
  steps: string[];
  terminal_templates: string[];
  choke_templates: string[];
  volume_weekly: number;
  conversion_rate: number;
  avg_steps: number;
  dropoff_rates: Array<{ step: string; rate: number }>;
  status: string;
  discovered_at: string;
  approved_at: string | null;
}

function Sk({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded ${className}`}
      style={{ backgroundColor: "var(--t-skeleton)" }}
    />
  );
}

export default function DiscoveredFlowsPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const [flows, setFlows] = useState<Flow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    api
      .listDiscoveredFlows(projectId)
      .then((f) => {
        if (!cancelled) setFlows(f);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  async function handleAction(flowId: string, action: "approve" | "dismiss") {
    if (!projectId) return;
    setActionLoading(flowId);
    try {
      await api.updateFlowStatus(projectId, flowId, action);
      setFlows(
        (prev) =>
          prev?.map((f) =>
            f.id === flowId
              ? { ...f, status: action === "approve" ? "approved" : "dismissed" }
              : f,
          ) ?? null,
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setActionLoading(null);
    }
  }

  const loading = flows === null;
  const suggested = flows?.filter((f) => f.status === "suggested") ?? [];
  const approved = flows?.filter((f) => f.status === "approved") ?? [];
  const dismissed = flows?.filter((f) => f.status === "dismissed") ?? [];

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
              <Path weight="duotone" size={20} style={{ color: "var(--t-glow)" }} />
              Discovered flows
            </h1>
            <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
              Auto-detected from your session traffic — no manual setup needed
            </p>
          </div>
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
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Sk key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && flows && flows.length === 0 && (
        <div className="rounded-2xl p-8 text-center" style={panel}>
          <Path weight="duotone" size={40} className="mx-auto mb-3" style={{ color: "var(--t-text-faint)" }} />
          <p className="text-[13px] mb-1" style={{ color: "var(--t-text)" }}>
            No flows discovered yet
          </p>
          <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
            The discovery engine runs every 6 hours (and once on startup). Once
            enough sessions are classified, flows will appear here automatically.
          </p>
        </div>
      )}

      {/* Suggested flows — need action */}
      {suggested.length > 0 && (
        <section>
          <h2
            className="text-[11px] font-semibold uppercase tracking-wider mb-3 flex items-center gap-2"
            style={{ color: "var(--t-text-muted)" }}
          >
            <Brain weight="duotone" size={14} style={{ color: "var(--t-glow)" }} />
            Suggested flows ({suggested.length})
          </h2>
          <div className="space-y-3">
            {suggested.map((flow) => (
              <FlowCard
                key={flow.id}
                flow={flow}
                onApprove={() => handleAction(flow.id, "approve")}
                onDismiss={() => handleAction(flow.id, "dismiss")}
                loading={actionLoading === flow.id}
              />
            ))}
          </div>
        </section>
      )}

      {/* Approved flows */}
      {approved.length > 0 && (
        <section>
          <h2
            className="text-[11px] font-semibold uppercase tracking-wider mb-3 flex items-center gap-2"
            style={{ color: "var(--t-text-muted)" }}
          >
            <Check weight="duotone" size={14} style={{ color: "#22c55e" }} />
            Approved flows ({approved.length})
          </h2>
          <div className="space-y-3">
            {approved.map((flow) => (
              <FlowCard key={flow.id} flow={flow} />
            ))}
          </div>
        </section>
      )}

      {/* Dismissed */}
      {dismissed.length > 0 && (
        <section>
          <h2
            className="text-[11px] font-semibold uppercase tracking-wider mb-3"
            style={{ color: "var(--t-text-faint)" }}
          >
            Dismissed ({dismissed.length})
          </h2>
          <div className="space-y-2 opacity-60">
            {dismissed.map((flow) => (
              <FlowCard key={flow.id} flow={flow} compact />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function FlowCard({
  flow,
  onApprove,
  onDismiss,
  loading,
  compact,
}: {
  flow: Flow;
  onApprove?: () => void;
  onDismiss?: () => void;
  loading?: boolean;
  compact?: boolean;
}) {
  const chokeSet = new Set(flow.choke_templates);
  const terminalSet = new Set(flow.terminal_templates);

  return (
    <div className="rounded-2xl p-4 md:p-5" style={panel}>
      {/* Header row */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span
              className="text-[14px] font-semibold"
              style={{ ...mono, color: "var(--t-text)" }}
            >
              {flow.name.replace(/_/g, " ")}
            </span>
            {flow.status === "approved" && (
              <span
                className="text-[9px] px-1.5 py-0.5 rounded uppercase tracking-wider font-semibold"
                style={{ color: "#22c55e", backgroundColor: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.3)" }}
              >
                active
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-[11px]" style={{ color: "var(--t-text-muted)" }}>
            <span className="flex items-center gap-1">
              <Users weight="duotone" size={11} />
              {fmtN(flow.volume_weekly)}/week
            </span>
            <span className="flex items-center gap-1" style={{ color: flow.conversion_rate > 0.5 ? "#22c55e" : "#f59e0b" }}>
              <TrendDown weight="duotone" size={11} />
              {fmtPct(flow.conversion_rate)} convert
            </span>
            <span>
              {flow.avg_steps} steps avg
            </span>
          </div>
        </div>

        {/* Actions */}
        {flow.status === "suggested" && onApprove && onDismiss && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={onApprove}
              disabled={loading}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-50"
              style={{
                color: "#fff",
                background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
              }}
            >
              <Check weight="bold" size={12} />
              Approve
            </button>
            <button
              onClick={onDismiss}
              disabled={loading}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-50"
              style={{
                color: "var(--t-text-faint)",
                border: "1px solid var(--t-panel-border)",
              }}
            >
              <X weight="bold" size={12} />
            </button>
          </div>
        )}
      </div>

      {/* Step flow visualization */}
      {!compact && (
        <div className="flex items-center gap-0 overflow-x-auto pb-2 mb-3">
          {flow.steps.map((step, i) => {
            const isChoke = chokeSet.has(step);
            const isTerminal = terminalSet.has(step);
            const dropoff = flow.dropoff_rates.find((d) => d.step === step);
            const dropPct = dropoff ? dropoff.rate : 0;

            return (
              <div key={`${step}-${i}`} className="flex items-center shrink-0">
                {i > 0 && (
                  <ArrowRight
                    weight="bold"
                    size={10}
                    className="mx-1"
                    style={{ color: "var(--t-text-faint)" }}
                  />
                )}
                <div
                  className="flex flex-col items-center px-2 py-1.5 rounded-lg relative"
                  style={{
                    backgroundColor: isChoke
                      ? "rgba(239,68,68,0.08)"
                      : isTerminal
                        ? "rgba(34,197,94,0.08)"
                        : "var(--t-well-bg)",
                    border: `1px solid ${
                      isChoke
                        ? "rgba(239,68,68,0.3)"
                        : isTerminal
                          ? "rgba(34,197,94,0.3)"
                          : "var(--t-panel-border)"
                    }`,
                    minWidth: 80,
                  }}
                >
                  <span
                    className="text-[10px] font-mono truncate max-w-[120px]"
                    style={{
                      color: isChoke
                        ? "#ef4444"
                        : isTerminal
                          ? "#22c55e"
                          : "var(--t-text)",
                    }}
                    title={step}
                  >
                    {shortenUrl(step)}
                  </span>
                  {dropPct > 0.05 && (
                    <span
                      className="text-[8px] mt-0.5"
                      style={{ color: dropPct > 0.25 ? "#ef4444" : "var(--t-text-faint)" }}
                    >
                      {fmtPct(dropPct)} drop
                    </span>
                  )}
                  {isChoke && (
                    <Lightning
                      weight="fill"
                      size={8}
                      style={{ color: "#ef4444" }}
                      className="absolute -top-1.5 -right-1.5"
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Choke points callout */}
      {!compact && flow.choke_templates.length > 0 && (
        <div
          className="rounded-lg px-3 py-2 text-[11px] flex items-start gap-2"
          style={{
            backgroundColor: "rgba(239,68,68,0.05)",
            border: "1px solid rgba(239,68,68,0.15)",
            color: "var(--t-text-muted)",
          }}
        >
          <Lightning weight="fill" size={11} className="mt-0.5 shrink-0" style={{ color: "#ef4444" }} />
          <span>
            <strong style={{ color: "#ef4444" }}>Choke point{flow.choke_templates.length > 1 ? "s" : ""}:</strong>{" "}
            {flow.choke_templates.map(shortenUrl).join(", ")} — users drop off here at high rates
          </span>
        </div>
      )}
    </div>
  );
}
