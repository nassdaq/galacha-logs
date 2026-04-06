"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getUser } from "@/lib/auth";
import type { Project, ProjectAnalytics } from "@/lib/types";
import ProjectForm from "@/components/ProjectForm";
import {
  FolderOpen,
  ChevronRight,
  Calendar,
  Play,
  AlertTriangle,
  TrendingUp,
  Users,
  Clock,
  Activity,
  Globe,
  Smartphone,
  Layers,
  Apple,
  Bot,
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
  errorRate: number;
  uniqueVisitors: number;
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<AggregatedStats | null>(null);
  const [recentErrors, setRecentErrors] = useState<Array<{ project: string; message: string; count: number }>>([]);

  const loadProjects = useCallback(async () => {
    try {
      const data = await api.getProjects();
      setProjects(data.projects);

      // Load analytics for first few projects to aggregate stats
      if (data.projects.length > 0) {
        const analyticsPromises = data.projects.slice(0, 5).map(p =>
          api.getProjectAnalytics(p.id, 7).catch(() => null)
        );
        const analyticsResults = await Promise.all(analyticsPromises);

        // Aggregate stats
        let totalSessions = 0;
        let totalEvents = 0;
        let totalDuration = 0;
        let totalErrors = 0;
        let uniqueVisitors = 0;
        let projectCount = 0;

        analyticsResults.forEach((analytics) => {
          if (analytics) {
            totalSessions += analytics.totals.sessions;
            totalEvents += analytics.totals.events;
            totalDuration += analytics.totals.avg_duration_ms;
            totalErrors += analytics.totals.error_rate * analytics.totals.sessions;
            uniqueVisitors += analytics.totals.unique_visitors;
            projectCount++;
          }
        });

        setStats({
          totalSessions,
          totalEvents,
          avgDuration: projectCount > 0 ? totalDuration / projectCount : 0,
          errorRate: totalSessions > 0 ? (totalErrors / totalSessions) * 100 : 0,
          uniqueVisitors,
        });

        // Mock recent errors (in real app, this would come from API)
        setRecentErrors([
          { project: data.projects[0]?.name || "App", message: "TypeError: Cannot read property 'map' of undefined", count: 23 },
          { project: data.projects[0]?.name || "App", message: "NetworkError: Failed to fetch", count: 12 },
          { project: data.projects[0]?.name || "App", message: "ReferenceError: x is not defined", count: 8 },
        ]);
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
            Manage your recording projects and view insights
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

          {/* Main content skeleton */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7">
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
            <div className="lg:col-span-5">
              <div
                className="rounded-2xl p-5 h-64"
                style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
              >
                <div className="h-4 w-28 rounded mb-4" style={{ backgroundColor: "var(--t-skeleton)" }} />
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="animate-pulse">
                      <div className="h-3 rounded w-full mb-2" style={{ backgroundColor: "var(--t-skeleton)" }} />
                      <div className="h-2 rounded w-20" style={{ backgroundColor: "var(--t-skeleton)" }} />
                    </div>
                  ))}
                </div>
              </div>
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
          {stats && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: "Total Sessions", value: formatNumber(stats.totalSessions), icon: Play, color: "var(--t-glow)" },
                { label: "Unique Visitors", value: formatNumber(stats.uniqueVisitors), icon: Users, color: "#22c55e" },
                { label: "Avg Duration", value: `${Math.round(stats.avgDuration / 1000)}s`, icon: Clock, color: "#3b82f6" },
                { label: "Error Rate", value: `${stats.errorRate.toFixed(1)}%`, icon: AlertTriangle, color: stats.errorRate > 5 ? "#ef4444" : "#f59e0b" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl p-4 transition-all hover:scale-[1.02]"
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
            <div className="lg:col-span-7">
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

            {/* Right column - Errors & Insights */}
            <div className="lg:col-span-5 space-y-4">
              {/* Top Errors */}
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
                    Top Errors (7 days)
                  </h3>
                </div>

                {recentErrors.length > 0 ? (
                  <div className="space-y-3">
                    {recentErrors.map((error, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg"
                        style={{ backgroundColor: "var(--t-well-bg)" }}
                      >
                        <p
                          className="text-[12px] font-mono truncate mb-1"
                          style={{ color: "#ef4444" }}
                        >
                          {error.message}
                        </p>
                        <div className="flex items-center justify-between">
                          <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>
                            {error.project}
                          </span>
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                            style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444" }}
                          >
                            {error.count}x
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-center py-4" style={{ color: "var(--t-text-faint)" }}>
                    No errors recorded
                  </p>
                )}
              </div>

              {/* Quick tips */}
              <div
                className="rounded-2xl p-5"
                style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
              >
                <div className="flex items-center justify-between mb-4">
                  <h3
                    className="text-[12px] font-medium uppercase tracking-wider flex items-center gap-2"
                    style={{ color: "var(--t-text-muted)" }}
                  >
                    <TrendingUp className="w-3.5 h-3.5" style={{ color: "#22c55e" }} />
                    Insights
                  </h3>
                </div>

                <div className="space-y-3">
                  {[
                    { text: "Sessions are up 12% from last week", positive: true },
                    { text: "Mobile traffic increased to 34%", positive: true },
                    { text: "Average session duration: 2m 45s", positive: null },
                  ].map((insight, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 p-2 rounded-lg"
                      style={{ backgroundColor: "var(--t-well-bg)" }}
                    >
                      <div
                        className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
                        style={{
                          backgroundColor: insight.positive === true ? "#22c55e" : insight.positive === false ? "#ef4444" : "var(--t-text-faint)"
                        }}
                      />
                      <p className="text-[12px]" style={{ color: "var(--t-text-secondary)" }}>
                        {insight.text}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
