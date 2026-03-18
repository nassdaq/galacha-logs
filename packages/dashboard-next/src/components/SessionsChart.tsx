"use client";

import type { Session } from "@/lib/types";

interface Props {
  sessions: Session[];
  loading?: boolean;
}

const BAR_COLORS = [
  "#6366f1",
  "#7c3aed",
  "#a78bfa",
  "#8b5cf6",
  "#6d28d9",
  "#818cf8",
  "#c4b5fd",
];

export default function SessionsChart({ sessions, loading }: Props) {
  const days: { label: string; count: number }[] = [];
  const now = new Date();

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString("en", { weekday: "short" });
    const count = sessions.filter(
      (s) => s.start_time.slice(0, 10) === key
    ).length;
    days.push({ label, count });
  }

  const maxCount = Math.max(...days.map((d) => d.count), 1);

  if (loading) {
    return (
      <div className="rounded-2xl p-5 h-full flex flex-col" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
        <div className="h-3.5 rounded w-28 mb-4 animate-pulse shrink-0" style={{ backgroundColor: "var(--t-skeleton)" }} />
        <div className="flex-1 rounded animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
      </div>
    );
  }

  const viewW = 260;
  const viewH = 160;
  const chartBottom = 134;
  const chartHeight = 120;
  const barWidth = 20;
  const totalGaps = viewW - barWidth * 7;
  const gap = totalGaps / 8;

  return (
    <div className="rounded-2xl p-5 h-full flex flex-col" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
      {/* Static title */}
      <h3 className="text-[13px] font-medium uppercase tracking-wider mb-4 shrink-0" style={{ color: "var(--t-text-muted)" }}>
        This Week
      </h3>

      {/* Chart fills available space */}
      <div className="flex-1 flex items-center justify-center min-h-0">
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${viewW} ${viewH}`}
          preserveAspectRatio="xMidYMid meet"
          className="overflow-visible"
        >
          <defs>
            {days.map((_, i) => (
              <linearGradient key={`grad-${i}`} id={`bar-grad-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={BAR_COLORS[i]} stopOpacity="1" />
                <stop offset="100%" stopColor={BAR_COLORS[i]} stopOpacity="0.5" />
              </linearGradient>
            ))}
            <filter id="bar-glow">
              <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#a78bfa" floodOpacity="0.2" />
            </filter>
          </defs>

          {/* Grid lines */}
          {[0.25, 0.5, 0.75].map((pct) => (
            <line
              key={pct}
              x1="0"
              y1={chartBottom - chartHeight * pct}
              x2={viewW}
              y2={chartBottom - chartHeight * pct}
              stroke="var(--t-separator)"
              strokeWidth="0.5"
            />
          ))}

          {days.map((day, i) => {
            const barH = Math.max(
              (day.count / maxCount) * chartHeight,
              day.count > 0 ? 6 : 2
            );
            const x = gap + i * (barWidth + gap);
            const y = chartBottom - barH;

            return (
              <g key={i}>
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={barH}
                  rx="4"
                  fill={day.count > 0 ? `url(#bar-grad-${i})` : "var(--t-chart-empty)"}
                  filter={day.count > 0 ? "url(#bar-glow)" : undefined}
                />
                {day.count > 0 && barH > 10 && (
                  <rect
                    x={x + 2}
                    y={y + 1}
                    width={barWidth - 4}
                    height={Math.min(barH * 0.3, 12)}
                    rx="2"
                    fill="var(--t-glass-shine)"
                  />
                )}
                <text
                  x={x + barWidth / 2}
                  y={chartBottom + 16}
                  textAnchor="middle"
                  fill="var(--t-text-faint)"
                  fontSize="10"
                  fontFamily="Roboto, sans-serif"
                >
                  {day.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
