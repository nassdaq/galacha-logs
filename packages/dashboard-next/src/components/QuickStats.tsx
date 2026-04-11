"use client";

import { Play, Lightning, FolderOpen } from "@phosphor-icons/react";

interface Props {
  totalSessions: number;
  totalEvents: number;
  activeProjects: number;
  loading?: boolean;
}

const stats = [
  { key: "sessions", label: "Sessions", icon: Play, color: "#7c3aed" },
  { key: "events", label: "Events", icon: Lightning, color: "#38a169" },
  { key: "projects", label: "Projects", icon: FolderOpen, color: "#d69e2e" },
] as const;

export default function QuickStats({
  totalSessions,
  totalEvents,
  activeProjects,
  loading,
}: Props) {
  const values = {
    sessions: totalSessions,
    events: totalEvents,
    projects: activeProjects,
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-4 shrink-0">
      {stats.map((stat) => {
        const Icon = stat.icon;
        return (
          <div
            key={stat.key}
            className="rounded-2xl p-5 flex flex-col transition-colors"
            style={{
              backgroundColor: "var(--t-panel-bg)",
              border: "1px solid var(--t-panel-border)",
            }}
          >
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center mb-3"
              style={{ backgroundColor: "var(--t-well-bg)" }}
            >
              <Icon weight="duotone" size={18} style={{ color: "var(--t-glow)" }} />
            </div>
            {loading ? (
              <div className="h-7 rounded w-14 mb-1 animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
            ) : (
              <p className="text-[22px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                {values[stat.key].toLocaleString()}
              </p>
            )}
            <p className="text-[12px] mt-0.5" style={{ color: "var(--t-text-muted)" }}>{stat.label}</p>
          </div>
        );
      })}
    </div>
  );
}
