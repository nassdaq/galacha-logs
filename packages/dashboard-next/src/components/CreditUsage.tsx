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

  // Pay-as-you-go breakdown
  const granted = credits.granted ?? 0;
  const purchased = credits.purchased ?? 0;
  const total = credits.total ?? credits.credits;
  const used = credits.used;
  const remaining = credits.remaining;
  const pct = total > 0 ? Math.round((remaining / total) * 100) : 0;
  const isLow = pct < 20;

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-dim uppercase tracking-wider">Sessions Balance</h3>
        <span className={`text-xs font-mono px-2 py-0.5 rounded-full ${isLow ? "bg-danger/10 text-danger" : "bg-glow-bg text-glow"}`}>
          {pct}% remaining
        </span>
      </div>

      <div className="flex items-baseline gap-2 mb-4">
        <span className="text-3xl font-bold font-mono">{remaining.toLocaleString()}</span>
        <span className="text-dim text-sm">/ {total.toLocaleString()} sessions</span>
      </div>

      <div className="h-2 bg-surface-3 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ease-out ${isLow ? "bg-danger" : "bg-glow"}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Granted + purchased breakdown */}
      {(granted > 0 || purchased > 0) && (
        <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
          <div className="bg-surface-2/50 rounded-lg px-3 py-2 border border-surface-3">
            <div className="flex items-center gap-1.5 text-dim mb-1">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z" />
              </svg>
              <span>Free / Granted</span>
            </div>
            <div className="font-mono font-bold text-lite">{granted.toLocaleString()}</div>
          </div>
          <div className="bg-surface-2/50 rounded-lg px-3 py-2 border border-surface-3">
            <div className="flex items-center gap-1.5 text-dim mb-1">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M1 10h22M5 6h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z" />
              </svg>
              <span>Purchased</span>
            </div>
            <div className="font-mono font-bold text-lite">{purchased.toLocaleString()}</div>
          </div>
        </div>
      )}

      <p className="mt-3 text-xs text-dim">{used.toLocaleString()} sessions used — pay-as-you-go, no monthly reset</p>
    </div>
  );
}
