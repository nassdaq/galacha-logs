"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { CreditsResponse } from "@/lib/types";

export default function CreditUsage() {
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .getCredits()
      .then(setCredits)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load credits"),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="card animate-pulse">
        <div className="h-4 bg-surface-3 rounded w-24 mb-4" />
        <div className="h-8 bg-surface-3 rounded w-32 mb-3" />
        <div className="h-2 bg-surface-3 rounded" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="card border-danger/20">
        <p className="text-danger text-sm">{error}</p>
      </div>
    );
  }

  if (!credits) return null;

  const used = credits.credits - credits.remaining;
  const pct = credits.credits > 0 ? Math.round((credits.remaining / credits.credits) * 100) : 0;
  const isLow = pct < 20;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-dim uppercase tracking-wider">Credit Usage</h3>
        <span className={`text-xs font-mono px-2 py-0.5 rounded-full ${isLow ? "bg-danger/10 text-danger" : "bg-glow-bg text-glow"}`}>
          {pct}% remaining
        </span>
      </div>

      <div className="flex items-baseline gap-2 mb-4">
        <span className="text-3xl font-bold font-mono">{credits.remaining.toLocaleString()}</span>
        <span className="text-dim text-sm">/ {credits.credits.toLocaleString()} credits</span>
      </div>

      <div className="h-2 bg-surface-3 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ease-out ${isLow ? "bg-danger" : "bg-glow"}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <p className="mt-3 text-xs text-dim">{used.toLocaleString()} credits used this billing period</p>
    </div>
  );
}
