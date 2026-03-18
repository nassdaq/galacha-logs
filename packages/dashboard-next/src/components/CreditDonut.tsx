"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { CreditsResponse } from "@/lib/types";

export default function CreditDonut() {
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getCredits()
      .then(setCredits)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl p-5 h-full flex flex-col" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
        <div className="h-3.5 rounded w-20 mb-4 animate-pulse shrink-0" style={{ backgroundColor: "var(--t-skeleton)" }} />
        <div className="flex-1 flex items-center justify-center">
          <div className="w-[120px] h-[120px] rounded-full animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
        </div>
      </div>
    );
  }

  if (!credits) return null;

  const used = credits.credits - credits.remaining;
  const pct =
    credits.credits > 0
      ? Math.round((credits.remaining / credits.credits) * 100)
      : 0;

  const r = 60;
  const circumference = 2 * Math.PI * r;
  const arcLength = (pct / 100) * circumference;

  return (
    <div className="rounded-2xl p-5 h-full flex flex-col" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
      {/* Static title */}
      <h3 className="text-[13px] font-medium uppercase tracking-wider mb-4 shrink-0" style={{ color: "var(--t-text-muted)" }}>
        Credits
      </h3>

      {/* Content fills available space */}
      <div className="flex-1 flex flex-col items-center justify-center min-h-0">
        <div className="relative">
          <svg width="120" height="120" viewBox="0 0 140 140">
            <circle
              cx="70"
              cy="70"
              r={r}
              fill="none"
              stroke="var(--t-donut-track)"
              strokeWidth="12"
            />
            <circle
              cx="70"
              cy="70"
              r={r}
              fill="none"
              stroke="var(--t-glow)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={`${arcLength} ${circumference - arcLength}`}
              transform="rotate(-90 70 70)"
              style={{ filter: `drop-shadow(0 0 6px var(--t-donut-glow))` }}
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[22px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
              {pct}%
            </span>
            <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>remaining</span>
          </div>
        </div>

        <div className="flex items-center justify-center gap-5 mt-3">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--t-glow)" }} />
            <span className="text-[11px]" style={{ color: "var(--t-text-muted)" }}>{credits.remaining.toLocaleString()} left</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--t-surface-3)" }} />
            <span className="text-[11px]" style={{ color: "var(--t-text-muted)" }}>{used.toLocaleString()} used</span>
          </div>
        </div>
      </div>
    </div>
  );
}
