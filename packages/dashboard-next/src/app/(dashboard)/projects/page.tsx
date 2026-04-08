"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getUser } from "@/lib/auth";
import type { Project } from "@/lib/types";
import ProjectForm from "@/components/ProjectForm";
import {
  FolderOpen,
  ChevronRight,
  Calendar,
  Play,
  Users,
  Clock,
  Activity,
  Globe,
  Smartphone,
  Layers,
  Apple,
  Bot,
  Zap,
  AlertTriangle,
} from "lucide-react";

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatNumber(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toString();
}

const PLATFORM_ICONS: Record<string, typeof Globe> = {
  web: Globe,
  'react-native': Smartphone,
  flutter: Layers,
  swift: Apple,
  kotlin: Bot,
};

interface AggregatedStats {
  totalSessions: number;
  totalEvents: number;
  avgDuration: number;
  uniqueVisitors: number;
}

interface TopError {
  message: string;
  count: number;
  last_seen: string;
  source: string | null;
  project_name: string | null;
  project_id: string | null;
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<AggregatedStats | null>(null);
  const [topErrors, setTopErrors] = useState<TopError[]>([]);

  const loadProjects = useCallback(async () => {
    try {
      const data = await api.getProjects();
      setProjects(data.projects);

      // Load analytics for projects to aggregate stats
      if (data.projects.length > 0) {
        const analyticsPromises = data.projects.slice(0, 5).map(p =>
          api.getProjectAnalytics(p.id, 7).catch(() => null)
        );
        const analyticsResults = await Promise.all(analyticsPromises);

        let totalSessions = 0;
        let totalEvents = 0;
        let totalDuration = 0;
        let uniqueVisitors = 0;
        let projectCount = 0;

        analyticsResults.forEach((analytics) => {
          if (analytics) {
            totalSessions += analytics.totals.sessions;
            totalEvents += analytics.totals.events;
            totalDuration += analytics.totals.avg_duration_ms;
            uniqueVisitors += analytics.totals.unique_visitors;
            projectCount++;
          }
        });

        setStats({
          totalSessions,
          totalEvents,
          avgDuration: projectCount > 0 ? totalDuration / projectCount : 0,
          uniqueVisitors,
        });

        // Load top errors
        try {
          const errorsData = await api.getTopErrors(undefined, 7);
          setTopErrors(errorsData.errors);
        } catch {
          // Errors endpoint might not exist yet
        }
      }
    } catch {
      // handled by API client
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const currentUser = getUser();

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      {/* Header */}
      <div className="flex items-center justify-between mb-6 shrink-0">
        <div>
          <h1
            className="text-[22px] font-semibold tracking-tight"
            style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}
          >
            Projects
          </h1>
          <p className="text-[13px] mt-1" style={{ color: "var(--t-text-muted)" }}>
            Manage your recording projects
          </p>
        </div>
        <ProjectForm onCreated={loadProjects} />
      </div>

      {loading ? (
        /* Loading skeleton */
        <div className="space-y-5">
          {/* Stats skeleton */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="rounded-xl p-4 animate-pulse"
                style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg" style={{ backgroundColor: "var(--t-skeleton)" }} />
                  <div className="flex-1">
                    <div className="h-5 rounded w-16 mb-1.5" style={{ backgroundColor: "var(--t-skeleton)" }} />
                    <div className="h-3 rounded w-20" style={{ backgroundColor: "var(--t-skeleton)" }} />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Projects list skeleton */}
          <div
            className="rounded-2xl p-5"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <div className="h-4 w-24 rounded mb-4" style={{ backgroundColor: "var(--t-skeleton)" }} />
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 animate-pulse py-3">
                  <div className="w-10 h-10 rounded-xl" style={{ backgroundColor: "var(--t-skeleton)" }} />
                  <div className="flex-1">
                    <div className="h-4 rounded w-32 mb-1.5" style={{ backgroundColor: "var(--t-skeleton)" }} />
                    <div className="h-3 rounded w-24" style={{ backgroundColor: "var(--t-skeleton)" }} />
                  </div>
                  <div className="w-5 h-5 rounded" style={{ backgroundColor: "var(--t-skeleton)" }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : projects.length === 0 ? (
        /* Empty state */
        <div
          className="rounded-2xl p-10 flex flex-col items-center justify-center flex-1"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4"
            style={{ backgroundColor: "var(--t-well-bg)" }}
          >
            <FolderOpen className="w-7 h-7" style={{ color: "var(--t-text-muted)" }} />
          </div>
          <h3
            className="text-[16px] font-semibold mb-2"
            style={{ color: "var(--t-text)" }}
          >
            No projects yet
          </h3>
          <p
            className="text-[13px] max-w-sm text-center mb-5"
            style={{ color: "var(--t-text-muted)" }}
          >
            Create your first project to start recording user sessions on your website.
          </p>
          <ProjectForm onCreated={loadProjects} />
        </div>
      ) : (
        /* Main content */
        <div className="space-y-5 flex-1">
          {/* Stats cards */}
          {stats && stats.totalSessions > 0 && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: "Sessions (7d)", value: formatNumber(stats.totalSessions), icon: Play, color: "var(--t-glow)" },
                { label: "Unique Visitors", value: formatNumber(stats.uniqueVisitors), icon: Users, color: "#22c55e" },
                { label: "Total Events", value: formatNumber(stats.totalEvents), icon: Zap, color: "#f59e0b" },
                { label: "Avg Duration", value: stats.avgDuration > 0 ? `${Math.round(stats.avgDuration / 1000)}s` : "-", icon: Clock, color: "#3b82f6" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl p-4 transition-all"
                  style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-lg flex items-center justify-center"
                      style={{ backgroundColor: `${stat.color}15` }}
                    >
                      <stat.icon className="w-5 h-5" style={{ color: stat.color }} />
                    </div>
                    <div>
                      <p className="text-[18px] font-bold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                        {stat.value}
                      </p>
                      <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                        {stat.label}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Main grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Projects list */}
            <div className="lg:col-span-8">
              <div
                className="rounded-2xl p-5"
                style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
              >
                <div className="flex items-center justify-between mb-4">
                  <h3
                    className="text-[12px] font-medium uppercase tracking-wider"
                    style={{ color: "var(--t-text-muted)" }}
                  >
                    All Projects ({projects.length})
                  </h3>
                  <Activity className="w-4 h-4" style={{ color: "var(--t-text-faint)" }} />
                </div>

                <div className="space-y-1">
                  {projects.map((project, idx) => {
                const isShared = currentUser && project.user_id !== currentUser.user_id;
                const PlatformIcon = PLATFORM_ICONS[project.platform || 'web'] || Globe;

                return (
                  <Link
                    key={project.id}
                    href={`/projects/${project.id}`}
                    className="w-full flex items-center gap-3 py-3 px-2 rounded-lg transition-all text-left no-underline group"
                    style={{
                      borderBottom: idx < projects.length - 1 ? "1px solid var(--t-separator)" : "none",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = "var(--t-hover)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                  >
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 relative"
                      style={{ backgroundColor: "var(--t-well-bg)" }}
                    >
                      <span
                        className="text-[13px] font-semibold"
                        style={{ color: "var(--t-text-muted)" }}
                      >
                        {project.name.charAt(0).toUpperCase()}
                      </span>
                      <div
                        className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-md flex items-center justify-center"
                        style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
                      >
                        <PlatformIcon className="w-2.5 h-2.5" style={{ color: "var(--t-text-faint)" }} />
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-medium truncate flex items-center gap-1.5" style={{ color: "var(--t-text)" }}>
                        {project.name}
                        {isShared && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded font-medium" style={{ color: "var(--t-glow)", backgroundColor: "rgba(139,92,246,0.1)" }}>
                            Shared
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] flex items-center gap-1.5" style={{ color: "var(--t-text-faint)" }}>
                        <Calendar className="w-3 h-3" />
                        {formatDate(project.created_at)}
                      </p>
                    </div>

                    <ChevronRight
                      className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                      style={{ color: "var(--t-text-faint)" }}
                    />
                  </Link>
                );
              })}
                </div>
              </div>
            </div>

            {/* Top Errors */}
            <div className="lg:col-span-4">
              <div
                className="rounded-2xl p-5"
                style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
              >
                <div className="flex items-center justify-between mb-4">
                  <h3
                    className="text-[12px] font-medium uppercase tracking-wider flex items-center gap-2"
                    style={{ color: "var(--t-text-muted)" }}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" style={{ color: "#f59e0b" }} />
                    Top Errors (7d)
                  </h3>
                </div>

                {topErrors.length > 0 ? (
                  <div className="space-y-2">
                    {topErrors.slice(0, 5).map((error, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg"
                        style={{ backgroundColor: "var(--t-well-bg)" }}
                      >
                        <div className="flex items-center gap-1.5 mb-1.5">
                          {error.project_name && (
                            <Link
                              href={`/projects/${error.project_id}`}
                              className="text-[9px] px-1.5 py-0.5 rounded font-medium shrink-0 no-underline transition-opacity hover:opacity-80"
                              style={{ color: "var(--t-glow)", backgroundColor: "rgba(139,92,246,0.1)" }}
                            >
                              {error.project_name}
                            </Link>
                          )}
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ml-auto"
                            style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444" }}
                          >
                            {error.count}x
                          </span>
                        </div>
                        <p
                          className="text-[11px] font-mono truncate mb-1"
                          style={{ color: "#ef4444" }}
                          title={error.message}
                        >
                          {error.message}
                        </p>
                        <span className="text-[10px] truncate block" style={{ color: "var(--t-text-faint)" }}>
                          {error.source ? error.source.replace(/https?:\/\/[^/]+/, '') : "Unknown source"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <div
                      className="w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3"
                      style={{ backgroundColor: "var(--t-well-bg)" }}
                    >
                      <AlertTriangle className="w-5 h-5" style={{ color: "var(--t-text-faint)" }} />
                    </div>
                    <p className="text-[12px]" style={{ color: "var(--t-text-muted)" }}>
                      No errors recorded
                    </p>
                    <p className="text-[11px] mt-1" style={{ color: "var(--t-text-faint)" }}>
                      Errors will appear here when captured
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
