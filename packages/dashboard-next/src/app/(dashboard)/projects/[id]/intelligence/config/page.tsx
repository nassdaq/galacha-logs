"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import type { IntentRule } from "@/lib/types";
import {
  ArrowLeft,
  Brain,
  Plus,
  Trash,
  Check,
  Warning,
  FloppyDisk,
  BookOpen,
} from "@phosphor-icons/react";

const mono: React.CSSProperties = { fontFamily: "Montserrat, sans-serif" };
const panel: React.CSSProperties = {
  backgroundColor: "var(--t-panel-bg)",
  border: "1px solid var(--t-panel-border)",
};

const input: React.CSSProperties = {
  backgroundColor: "var(--t-well-bg)",
  border: "1px solid var(--t-panel-border)",
  color: "var(--t-text)",
};

function parseStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string");
  return [];
}

function parseRules(v: unknown): IntentRule[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null)
    .map((r) => ({
      name: typeof r.name === "string" ? r.name : "",
      url_patterns: parseStringArray(r.url_patterns),
      completion_url_patterns: parseStringArray(r.completion_url_patterns),
      weight: typeof r.weight === "number" ? r.weight : 0.5,
    }))
    .filter((r) => r.name.length > 0);
}

export default function IntentConfigPage() {
  const { id: projectId } = useParams<{ id: string }>();

  const [rules, setRules] = useState<IntentRule[]>([]);
  const [successPatterns, setSuccessPatterns] = useState<string[]>([]);
  const [errorPatterns, setErrorPatterns] = useState<string[]>([]);
  const [defaultWeight, setDefaultWeight] = useState<number>(0.0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    (async () => {
      try {
        const cfg = await api.getIntentConfig(projectId);
        setRules(parseRules(cfg.rules));
        setSuccessPatterns(parseStringArray(cfg.success_url_patterns));
        setErrorPatterns(parseStringArray(cfg.error_url_patterns));
        setDefaultWeight(cfg.default_weight || 0);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId]);

  function addRule() {
    setRules([
      ...rules,
      {
        name: "",
        url_patterns: [""],
        completion_url_patterns: [],
        weight: 0.5,
      },
    ]);
  }

  function removeRule(idx: number) {
    setRules(rules.filter((_, i) => i !== idx));
  }

  function updateRule(idx: number, patch: Partial<IntentRule>) {
    setRules(
      rules.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    );
  }

  async function save() {
    if (!projectId) return;
    setSaving(true);
    setError(null);
    try {
      const cleanRules: IntentRule[] = rules
        .filter((r) => r.name.trim().length > 0)
        .map((r) => ({
          name: r.name.trim(),
          url_patterns: r.url_patterns.filter((p) => p.trim().length > 0),
          completion_url_patterns: (r.completion_url_patterns || []).filter(
            (p) => p.trim().length > 0,
          ),
          weight: typeof r.weight === "number" ? r.weight : 0.5,
        }));
      await api.setIntentConfig(projectId, {
        rules: cleanRules,
        success_url_patterns: successPatterns.filter((p) => p.trim().length > 0),
        error_url_patterns: errorPatterns.filter((p) => p.trim().length > 0),
        default_weight: defaultWeight,
      });
      setSavedAt(new Date());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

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
        <div className="flex-1">
          <h1 className="text-[16px] font-semibold flex items-center gap-2" style={mono}>
            <Brain weight="duotone" size={18} style={{ color: "var(--t-glow)" }} />
            Intent rules
          </h1>
          <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
            Teach the classifier your own vocabulary. Sessions that don&apos;t match any rule still
            get generic behavioral labels.
          </p>
        </div>
        <button
          onClick={save}
          disabled={saving || loading}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-semibold transition-colors disabled:opacity-50"
          style={{
            background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
            color: "#fff",
          }}
        >
          {saving ? "Saving…" : savedAt ? <><Check weight="bold" size={14} /> Saved</> : <><FloppyDisk weight="duotone" size={14} /> Save</>}
        </button>
      </div>

      {error && (
        <div
          className="rounded-xl p-3 text-[12px] flex items-start gap-2"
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

      {/* ── Explainer ── */}
      <div
        className="rounded-xl p-4 text-[11px] leading-relaxed"
        style={{
          backgroundColor: "rgba(167,139,250,0.05)",
          border: "1px solid rgba(167,139,250,0.2)",
          color: "var(--t-text-muted)",
        }}
      >
        <div className="flex items-start gap-2">
          <BookOpen weight="duotone" size={14} style={{ color: "var(--t-glow)" }} className="mt-0.5 shrink-0" />
          <div>
            <p className="mb-1" style={{ color: "var(--t-text)" }}>
              <strong>How it works:</strong> For each intent you care about (checkout,
              enrollment, KYC, order, whatever), add a rule. The classifier matches a rule when
              any <code className="font-mono">url_patterns</code> substring appears in the
              session&apos;s page trail. If a
              <code className="font-mono">completion_url_patterns</code> also appears, the
              outcome becomes <em>success</em>; otherwise it&apos;s <em>dropoff</em>.
            </p>
            <p className="mt-1">
              <strong>Weight</strong> (0–1) controls how important this intent is for
              prioritization. A checkout drop at weight 1.0 ranks higher than a signup drop at
              weight 0.5. Leave empty rules alone — unconfigured projects still work with
              generic behavioral labels.
            </p>
          </div>
        </div>
      </div>

      {/* ── Rules list ── */}
      <div className="rounded-2xl p-4 md:p-5 space-y-4" style={panel}>
        <div className="flex items-center justify-between">
          <h3
            className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider flex items-center gap-2"
            style={{ color: "var(--t-text-muted)" }}
          >
            <Brain weight="duotone" size={14} />
            Intent rules ({rules.length})
          </h3>
          <button
            onClick={addRule}
            className="flex items-center gap-1 text-[11px] px-2 py-1 rounded transition-colors"
            style={{ color: "var(--t-glow)", border: "1px solid rgba(167,139,250,0.3)" }}
          >
            <Plus weight="bold" size={12} />
            Add rule
          </button>
        </div>

        {loading && (
          <div className="text-center py-6 text-[11px]" style={{ color: "var(--t-text-faint)" }}>
            Loading…
          </div>
        )}

        {!loading && rules.length === 0 && (
          <div
            className="rounded-lg p-6 text-center text-[11px]"
            style={{ backgroundColor: "var(--t-well-bg)" }}
          >
            <p style={{ color: "var(--t-text-muted)" }}>
              No rules yet. Sessions will use generic behavioral labels
              (<code className="font-mono">bounce</code>, <code className="font-mono">form_flow</code>, <code className="font-mono">errored</code>…).
            </p>
            <button
              onClick={addRule}
              className="mt-3 text-[11px] px-3 py-1.5 rounded"
              style={{ color: "var(--t-glow)", border: "1px solid rgba(167,139,250,0.3)" }}
            >
              Add your first rule
            </button>
          </div>
        )}

        {rules.map((rule, idx) => (
          <RuleRow
            key={idx}
            rule={rule}
            onChange={(patch) => updateRule(idx, patch)}
            onRemove={() => removeRule(idx)}
          />
        ))}
      </div>

      {/* ── Global URL patterns ── */}
      <div className="rounded-2xl p-4 md:p-5 space-y-4" style={panel}>
        <h3
          className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider flex items-center gap-2"
          style={{ color: "var(--t-text-muted)" }}
        >
          <BookOpen weight="duotone" size={14} />
          Global URL hints
        </h3>
        <p className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>
          Fallback hints applied when no intent rule matches. Example: add{" "}
          <code className="font-mono">/success</code> / <code className="font-mono">/thank-you</code>{" "}
          so any session that reaches them is marked successful.
        </p>

        <TokenEditor
          label="Success URL substrings"
          tokens={successPatterns}
          onChange={setSuccessPatterns}
          color="#22c55e"
          placeholder="/success"
        />

        <TokenEditor
          label="Error URL substrings"
          tokens={errorPatterns}
          onChange={setErrorPatterns}
          color="#ef4444"
          placeholder="/error"
        />

        <div>
          <label className="text-[10px] uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
            Default weight (unconfigured sessions)
          </label>
          <input
            type="number"
            min={0}
            max={1}
            step={0.1}
            value={defaultWeight}
            onChange={(e) => setDefaultWeight(parseFloat(e.target.value) || 0)}
            className="mt-1 w-32 px-2 py-1.5 rounded text-[12px] tabular-nums"
            style={input}
          />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// Rule editor row
// ─────────────────────────────────────────────
function RuleRow({
  rule,
  onChange,
  onRemove,
}: {
  rule: IntentRule;
  onChange: (patch: Partial<IntentRule>) => void;
  onRemove: () => void;
}) {
  return (
    <div
      className="rounded-xl p-4 space-y-3"
      style={{ backgroundColor: "var(--t-well-bg)", border: "1px solid var(--t-panel-border)" }}
    >
      <div className="flex items-start gap-2">
        <input
          type="text"
          value={rule.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="intent name (e.g. order_medicine)"
          className="flex-1 px-3 py-2 rounded text-[13px] font-mono"
          style={input}
        />
        <input
          type="number"
          min={0}
          max={1}
          step={0.1}
          value={rule.weight ?? 0.5}
          onChange={(e) => onChange({ weight: parseFloat(e.target.value) || 0 })}
          className="w-20 px-2 py-2 rounded text-[12px] tabular-nums"
          style={input}
          title="weight (0-1)"
        />
        <button
          onClick={onRemove}
          className="w-9 h-9 rounded flex items-center justify-center transition-colors"
          style={{ color: "#ef4444", border: "1px solid rgba(239,68,68,0.3)" }}
          title="remove rule"
        >
          <Trash weight="duotone" size={14} />
        </button>
      </div>

      <TokenEditor
        label="URL patterns (any match triggers)"
        tokens={rule.url_patterns}
        onChange={(v) => onChange({ url_patterns: v })}
        color="var(--t-glow)"
        placeholder="/order"
      />

      <TokenEditor
        label="Completion URL patterns (any match = success)"
        tokens={rule.completion_url_patterns || []}
        onChange={(v) => onChange({ completion_url_patterns: v })}
        color="#22c55e"
        placeholder="/order/confirmed"
      />
    </div>
  );
}

// ─────────────────────────────────────────────
// Multi-token editor
// ─────────────────────────────────────────────
function TokenEditor({
  label,
  tokens,
  onChange,
  color,
  placeholder,
}: {
  label: string;
  tokens: string[];
  onChange: (v: string[]) => void;
  color: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");

  function add() {
    const t = draft.trim();
    if (!t) return;
    onChange([...tokens, t]);
    setDraft("");
  }

  return (
    <div>
      <label className="text-[10px] uppercase tracking-wider block mb-1" style={{ color: "var(--t-text-muted)" }}>
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5 p-2 rounded" style={input}>
        {tokens.map((t, i) => (
          <span
            key={`${t}-${i}`}
            className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded font-mono"
            style={{
              color,
              backgroundColor: `${color === "var(--t-glow)" ? "rgba(167,139,250,0.1)" : `${color}18`}`,
              border: `1px solid ${color === "var(--t-glow)" ? "rgba(167,139,250,0.3)" : `${color}40`}`,
            }}
          >
            {t}
            <button
              onClick={() => onChange(tokens.filter((_, idx) => idx !== i))}
              className="ml-0.5 opacity-60 hover:opacity-100"
              title="remove"
            >
              ×
            </button>
          </span>
        ))}
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
          placeholder={placeholder || "add pattern…"}
          className="flex-1 min-w-[120px] px-1 py-0.5 text-[11px] bg-transparent outline-none"
          style={{ color: "var(--t-text)" }}
        />
      </div>
    </div>
  );
}
