"use client";

/**
 * Intelligence report — print-optimized layout.
 *
 * Renders a clean, formal, single-document view that a Product Manager
 * can save as a PDF with the browser's "Print → Save as PDF" dialog.
 * The page auto-triggers print() once data is loaded so the flow is:
 *
 *   1. Click "Export PDF" on /intelligence
 *   2. New tab opens this page
 *   3. Data fetches, page renders, browser print dialog appears
 *   4. User saves PDF and shares
 *
 * No headless browser, no PDF library, no fonts to ship — the browser's
 * native PDF engine produces a result that's already excellent.
 */

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import type {
  BucketRow,
  IntelligenceOverview,
  Outcome,
} from "@/lib/types";

// Plain serif/sans stack — no theme variables. Print should look like a
// real document, not the dark dashboard skin.

function fmtN(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString();
}

function fmtPct(n: number | null | undefined): string {
  if (n == null) return "—";
  return `${(n * 100).toFixed(0)}%`;
}

function fmtDate(d: Date): string {
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const OUTCOME_LABEL: Record<Outcome, string> = {
  success: "Success",
  dropoff: "Drop-off",
  technical_failure: "Technical failure",
  rage_abandon: "Rage abandon",
  bounce: "Bounce",
  in_progress: "In progress",
};

export default function IntelligenceReportPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const search = useSearchParams();
  const days = parseInt(search?.get("days") || "30", 10);

  const [overview, setOverview] = useState<IntelligenceOverview | null>(null);
  const [buckets, setBuckets] = useState<BucketRow[] | null>(null);
  const [projectName, setProjectName] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [autoprint, setAutoprint] = useState(true);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;

    (async () => {
      try {
        const [ov, bs, projects] = await Promise.all([
          api.getIntelligenceOverview(projectId),
          api.listBuckets(projectId, { sort: "value", limit: 10 }),
          api.getProjects(),
        ]);
        if (cancelled) return;
        setOverview(ov);
        setBuckets(bs);
        const proj = projects.projects.find((p) => p.id === projectId);
        if (proj) setProjectName(proj.name);
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Auto-trigger print once data is loaded. Small delay so the layout
  // settles. User can cancel and re-trigger from the print button.
  useEffect(() => {
    if (!autoprint || !overview || !buckets) return;
    const t = setTimeout(() => window.print(), 600);
    return () => clearTimeout(t);
  }, [autoprint, overview, buckets]);

  if (error) {
    return (
      <div className="report-shell">
        <p style={{ color: "#b91c1c", fontFamily: "ui-sans-serif, system-ui" }}>
          Failed to load report: {error}
        </p>
      </div>
    );
  }

  if (!overview || !buckets) {
    return (
      <div className="report-shell">
        <p style={{ color: "#6b7280", fontFamily: "ui-sans-serif, system-ui" }}>
          Generating report…
        </p>
      </div>
    );
  }

  const generated = new Date();
  const totals = overview.totals;
  const llmCoverage = overview.bucket_count
    ? (overview.llm_covered_bucket_count / overview.bucket_count) * 100
    : 0;

  return (
    <>
      {/* Print + screen styles */}
      <style jsx global>{`
        @page {
          size: A4;
          margin: 18mm 16mm 22mm 16mm;
        }
        @media print {
          body {
            background: white !important;
            color: #0a0a0a !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .report-toolbar {
            display: none !important;
          }
          .page-break {
            page-break-before: always;
          }
          aside,
          nav {
            display: none !important;
          }
          .report-shell {
            margin: 0 !important;
            padding: 0 !important;
            max-width: none !important;
          }
        }
        .report-shell {
          background: white;
          color: #0a0a0a;
          max-width: 820px;
          margin: 0 auto;
          padding: 48px 56px 64px 56px;
          font-family:
            "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
          font-size: 13px;
          line-height: 1.55;
        }
        .report-shell h1,
        .report-shell h2,
        .report-shell h3 {
          font-family: "Montserrat", "Inter", sans-serif;
          color: #0a0a0a;
          letter-spacing: -0.01em;
          margin: 0;
        }
        .report-shell table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
        }
      `}</style>

      {/* Floating toolbar — visible on screen, hidden in print */}
      <div
        className="report-toolbar"
        style={{
          position: "fixed",
          top: 16,
          right: 16,
          display: "flex",
          gap: 8,
          zIndex: 50,
        }}
      >
        <button
          onClick={() => {
            setAutoprint(false);
            window.print();
          }}
          style={{
            padding: "8px 14px",
            borderRadius: 8,
            background: "#0a0a0a",
            color: "white",
            fontSize: 12,
            fontWeight: 600,
            border: "none",
            cursor: "pointer",
            fontFamily: "ui-sans-serif, system-ui",
          }}
        >
          Save as PDF
        </button>
        <button
          onClick={() => window.close()}
          style={{
            padding: "8px 14px",
            borderRadius: 8,
            background: "white",
            color: "#0a0a0a",
            fontSize: 12,
            fontWeight: 500,
            border: "1px solid #e5e7eb",
            cursor: "pointer",
            fontFamily: "ui-sans-serif, system-ui",
          }}
        >
          Close
        </button>
      </div>

      <article className="report-shell">
        {/* ── Cover ── */}
        <header
          style={{
            paddingBottom: 24,
            marginBottom: 32,
            borderBottom: "1px solid #e5e7eb",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              marginBottom: 16,
            }}
          >
            <span
              style={{
                fontSize: 11,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                color: "#6b7280",
                fontWeight: 600,
              }}
            >
              Galacha · Intelligence Report
            </span>
            <span style={{ fontSize: 11, color: "#6b7280" }}>
              {fmtDate(generated)}
            </span>
          </div>
          <h1 style={{ fontSize: 32, fontWeight: 700, marginBottom: 4 }}>
            {projectName || "Project"}
          </h1>
          <p style={{ fontSize: 13, color: "#6b7280", margin: 0 }}>
            User behaviour patterns and friction analysis · last {days} days
          </p>
        </header>

        {/* ── Executive summary (rule-based) ── */}
        <section style={{ marginBottom: 32 }}>
          <SectionTitle>Executive summary</SectionTitle>
          <p style={{ marginTop: 12, marginBottom: 0, color: "#374151" }}>
            {buildSummary(overview, buckets)}
          </p>
        </section>

        {/* ── Key metrics ── */}
        <section style={{ marginBottom: 32 }}>
          <SectionTitle>Key metrics</SectionTitle>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: 12,
              marginTop: 12,
            }}
          >
            <Metric label="Sessions classified" value={fmtN(totals.sessions_classified)} />
            <Metric label="Behavior buckets" value={fmtN(totals.unique_buckets)} />
            <Metric label="Avg value score" value={fmtPct(totals.avg_value_score)} />
            <Metric label="Avg friction score" value={fmtPct(totals.avg_friction_score)} />
          </div>
          <p style={{ fontSize: 11, color: "#9ca3af", marginTop: 10 }}>
            AI-generated narratives cover {overview.llm_covered_bucket_count} of{" "}
            {overview.bucket_count} buckets ({llmCoverage.toFixed(0)}%).
          </p>
        </section>

        {/* ── Top buckets ── */}
        <section style={{ marginBottom: 32 }}>
          <SectionTitle>Top behaviour patterns</SectionTitle>
          <p
            style={{
              fontSize: 11,
              color: "#6b7280",
              margin: "6px 0 14px 0",
            }}
          >
            Sessions grouped by intent, outcome, device, and network. Ranked by
            business value × frequency.
          </p>

          {buckets.length === 0 ? (
            <p style={{ color: "#9ca3af" }}>No buckets yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {buckets.slice(0, 8).map((b, idx) => (
                <BucketCard key={b.bucket_fingerprint} b={b} idx={idx + 1} />
              ))}
            </div>
          )}
        </section>

        {/* ── Page break before tables ── */}
        <div className="page-break" />

        {/* ── Intent × Outcome distribution ── */}
        <section style={{ marginBottom: 32 }}>
          <SectionTitle>Intent &times; outcome distribution</SectionTitle>
          {overview.by_intent_outcome.length === 0 ? (
            <p style={{ color: "#9ca3af", marginTop: 10 }}>No data.</p>
          ) : (
            <table style={{ marginTop: 12 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                  <th style={thStyle}>Intent</th>
                  <th style={thStyle}>Outcome</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>Sessions</th>
                </tr>
              </thead>
              <tbody>
                {overview.by_intent_outcome.slice(0, 25).map((r, i) => (
                  <tr key={i} style={{ borderBottom: "1px solid #f3f4f6" }}>
                    <td style={tdStyle}>{r.intent_label}</td>
                    <td style={tdStyle}>{OUTCOME_LABEL[r.outcome] ?? r.outcome}</td>
                    <td style={{ ...tdStyle, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                      {fmtN(r.count)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* ── Top friction tags ── */}
        {overview.top_friction_tags.length > 0 && (
          <section style={{ marginBottom: 32 }}>
            <SectionTitle>Top friction signals</SectionTitle>
            <p
              style={{
                fontSize: 11,
                color: "#6b7280",
                margin: "6px 0 14px 0",
              }}
            >
              Real failure modes only — idle time and tab-switching are
              excluded from this list.
            </p>
            <table style={{ marginTop: 6 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #e5e7eb" }}>
                  <th style={thStyle}>Signal</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>Sessions</th>
                </tr>
              </thead>
              <tbody>
                {overview.top_friction_tags.slice(0, 15).map((t) => (
                  <tr key={t.tag} style={{ borderBottom: "1px solid #f3f4f6" }}>
                    <td style={{ ...tdStyle, fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11 }}>
                      {t.tag}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                      {fmtN(t.count)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* ── Footer ── */}
        <footer
          style={{
            marginTop: 48,
            paddingTop: 16,
            borderTop: "1px solid #e5e7eb",
            fontSize: 10,
            color: "#9ca3af",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <span>Generated by Galacha · galacha.me</span>
          <span>{generated.toISOString()}</span>
        </footer>
      </article>
    </>
  );
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2
      style={{
        fontSize: 11,
        letterSpacing: "0.12em",
        textTransform: "uppercase",
        color: "#0a0a0a",
        fontWeight: 700,
        borderBottom: "1px solid #e5e7eb",
        paddingBottom: 6,
      }}
    >
      {children}
    </h2>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        border: "1px solid #e5e7eb",
        borderRadius: 6,
        padding: "10px 12px",
      }}
    >
      <div style={{ fontSize: 9, textTransform: "uppercase", letterSpacing: "0.08em", color: "#6b7280" }}>
        {label}
      </div>
      <div
        style={{
          fontSize: 22,
          fontWeight: 700,
          marginTop: 2,
          fontVariantNumeric: "tabular-nums",
          fontFamily: "Montserrat, ui-sans-serif, system-ui",
        }}
      >
        {value}
      </div>
    </div>
  );
}

function BucketCard({ b, idx }: { b: BucketRow; idx: number }) {
  const outcome = OUTCOME_LABEL[b.outcome] ?? b.outcome;
  return (
    <div
      style={{
        border: "1px solid #e5e7eb",
        borderRadius: 6,
        padding: "14px 16px",
        breakInside: "avoid",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 10,
          marginBottom: 6,
        }}
      >
        <span
          style={{
            fontSize: 10,
            color: "#9ca3af",
            fontWeight: 600,
            fontFamily: "ui-monospace, Menlo, monospace",
          }}
        >
          #{idx.toString().padStart(2, "0")}
        </span>
        <span style={{ fontSize: 14, fontWeight: 700 }}>
          {b.intent_label}
        </span>
        <span
          style={{
            fontSize: 10,
            padding: "2px 6px",
            borderRadius: 3,
            background: "#f3f4f6",
            color: "#374151",
            textTransform: "uppercase",
            letterSpacing: "0.06em",
            fontWeight: 600,
          }}
        >
          {outcome}
        </span>
        <span style={{ fontSize: 10, color: "#6b7280" }}>
          {b.device_class} · {b.network_quality}
        </span>
        <span
          style={{
            marginLeft: "auto",
            fontSize: 12,
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {fmtN(b.sample_size)} sessions
        </span>
      </div>

      {b.llm_narrative && (
        <p
          style={{
            margin: "6px 0",
            color: "#0a0a0a",
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          {b.llm_narrative}
        </p>
      )}

      {b.llm_hypothesis && (
        <p style={{ margin: "4px 0", fontSize: 11, color: "#6b7280" }}>
          <strong style={{ color: "#374151" }}>Likely cause: </strong>
          {b.llm_hypothesis}
        </p>
      )}

      {b.llm_recommended_fix && (
        <p style={{ margin: "4px 0 0 0", fontSize: 11, color: "#6b7280" }}>
          <strong style={{ color: "#374151" }}>Recommended action: </strong>
          {b.llm_recommended_fix}
        </p>
      )}

      <div
        style={{
          marginTop: 8,
          paddingTop: 6,
          borderTop: "1px solid #f3f4f6",
          display: "flex",
          gap: 16,
          fontSize: 10,
          color: "#6b7280",
        }}
      >
        <span>
          Value <strong style={{ color: "#0a0a0a" }}>{fmtPct(b.avg_value_score)}</strong>
        </span>
        <span>
          Friction <strong style={{ color: "#0a0a0a" }}>{fmtPct(b.avg_friction_score)}</strong>
        </span>
        <span style={{ fontFamily: "ui-monospace, Menlo, monospace" }}>
          {b.bucket_fingerprint.slice(0, 10)}
        </span>
      </div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 6px",
  fontSize: 10,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  color: "#6b7280",
  fontWeight: 600,
};

const tdStyle: React.CSSProperties = {
  padding: "8px 6px",
  fontSize: 12,
  color: "#0a0a0a",
};

// ─────────────────────────────────────────────
// Rule-based executive summary — domain-agnostic
// ─────────────────────────────────────────────
function buildSummary(
  ov: IntelligenceOverview,
  buckets: BucketRow[],
): string {
  const total = ov.totals.sessions_classified;
  if (total === 0) {
    return "No sessions have been classified yet. Once your users start interacting with the app the report will populate automatically.";
  }

  const buckCount = ov.totals.unique_buckets;
  const friction = ov.totals.avg_friction_score ?? 0;
  const value = ov.totals.avg_value_score ?? 0;
  const topFriction = ov.top_friction_tags[0]?.tag;
  const topBucket = buckets[0];

  const parts: string[] = [];
  parts.push(
    `Across ${total.toLocaleString()} classified sessions we identified ${buckCount} distinct behaviour patterns. Average business-value score is ${(value * 100).toFixed(0)}% and average friction score is ${(friction * 100).toFixed(0)}%.`,
  );

  if (topBucket) {
    parts.push(
      `The largest pattern is "${topBucket.intent_label}" ending in ${OUTCOME_LABEL[topBucket.outcome] ?? topBucket.outcome.replace(/_/g, " ")} on ${topBucket.device_class}, accounting for ${topBucket.sample_size.toLocaleString()} sessions.${topBucket.llm_recommended_fix ? ` Recommended action: ${topBucket.llm_recommended_fix}` : ""}`,
    );
  }

  if (topFriction) {
    parts.push(
      `The most common friction signal is \`${topFriction}\`, observed in ${ov.top_friction_tags[0].count.toLocaleString()} sessions.`,
    );
  } else {
    parts.push(
      "No significant friction signals were detected during this period — the user base is having a smooth experience.",
    );
  }

  return parts.join(" ");
}
