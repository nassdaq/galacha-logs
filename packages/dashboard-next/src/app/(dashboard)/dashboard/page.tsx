"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { Project, Session, SessionsResponse } from "@/lib/types";
import DashboardHeader from "@/components/DashboardHeader";
import QuickStats from "@/components/QuickStats";
import RecentSessions from "@/components/RecentSessions";
import CreditDonut from "@/components/CreditDonut";
import SessionsChart from "@/components/SessionsChart";
import DeviceBreakdown from "@/components/DeviceBreakdown";
import ProjectForm from "@/components/ProjectForm";
import { ChevronRight } from "lucide-react";

const PAGE_SIZE = 10;

export default function DashboardPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [totalEvents, setTotalEvents] = useState(0);
  const [totalSessions, setTotalSessions] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sessionsPage, setSessionsPage] = useState(1);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const activeProjectRef = useRef<string | null>(null);

  const loadSessions = useCallback(async (projectId: string, page: number) => {
    setSessionsLoading(true);
    try {
      const sessData: SessionsResponse = await api.getSessions(projectId, page, PAGE_SIZE);
      setSessions(sessData.sessions);
      setTotalSessions(sessData.total);
      setTotalEvents(sessData.total_events);
      setSessionsPage(page);
    } catch {
      // handled by API client
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const loadData = useCallback(async () => {
    try {
      const projectsData = await api.getProjects();
      setProjects(projectsData.projects);

      if (projectsData.projects.length > 0) {
        activeProjectRef.current = projectsData.projects[0].id;
        // Await sessions so we don't flash "No sessions" before data arrives
        await loadSessions(projectsData.projects[0].id, 1);
      }
    } catch {
      // handled by API client
    } finally {
      setLoading(false);
    }
  }, [loadSessions]);

  const handlePageChange = useCallback((page: number) => {
    if (!activeProjectRef.current) return;
    loadSessions(activeProjectRef.current, page);
  }, [loadSessions]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // No projects — show create prompt instead of empty dashboard
  if (!loading && projects.length === 0) {
    return (
      <div className="animate-fade-in flex flex-col flex-1 min-h-0">
        <DashboardHeader />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center max-w-[360px] mx-4">
            <div className="w-14 h-14 rounded-2xl mx-auto mb-5 flex items-center justify-center" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", opacity: 0.9 }}>
              <span className="text-white text-[22px] font-bold">G</span>
            </div>
            <h2 className="text-[18px] font-semibold mb-2" style={{ color: "var(--t-text)" }}>Create your first project</h2>
            <p className="text-[13px] mb-6" style={{ color: "var(--t-text-muted)" }}>
              Add a project to start recording sessions. You&apos;ll get an API key to drop into your site.
            </p>
            <ProjectForm onCreated={loadData} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      <DashboardHeader />

      {/* Stats row */}
      <QuickStats
        totalSessions={totalSessions}
        totalEvents={totalEvents}
        activeProjects={projects.length}
        loading={loading}
      />

      {/* 3-column grid — on mobile: stacked with fixed card heights. On lg+: flex fill viewport */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 md:gap-5 mt-4 md:mt-5 lg:flex-1 lg:min-h-0">
        {/* ── Left: Projects + Device Breakdown ── */}
        <div className="lg:col-span-3 flex flex-col gap-4 md:gap-5 min-h-0">
          {/* Projects card */}
          <div
            className="rounded-2xl p-4 md:p-5 flex flex-col h-[220px] md:h-[240px] lg:h-auto"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)", flex: "0 0 45%" }}
          >
            {/* Static title */}
            <div className="flex items-center justify-between mb-3 md:mb-4 shrink-0">
              <h3 className="text-[12px] md:text-[13px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
                Projects
              </h3>
              <ProjectForm onCreated={loadData} />
            </div>

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {loading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3 animate-pulse py-2">
                      <div className="w-8 h-8 rounded-lg" style={{ backgroundColor: "var(--t-skeleton)" }} />
                      <div className="flex-1">
                        <div className="h-3.5 rounded w-20 mb-1" style={{ backgroundColor: "var(--t-skeleton)" }} />
                        <div className="h-3 rounded w-28" style={{ backgroundColor: "var(--t-skeleton)" }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : projects.length === 0 ? (
                <p className="text-[13px] text-center py-8" style={{ color: "var(--t-text-faint)" }}>
                  No projects yet.
                </p>
              ) : (
                <div>
                  {projects.map((project, idx) => (
                    <Link
                      key={project.id}
                      href={`/projects/${project.id}`}
                      className="flex items-center gap-3 py-2.5 rounded-lg group transition-colors"
                      style={{
                        borderBottom: idx < projects.length - 1 ? "1px solid var(--t-separator)" : "none",
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; }}
                    >
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }}
                      >
                        <span className="text-white text-[11px] font-semibold">
                          {project.name.charAt(0).toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium truncate" style={{ color: "var(--t-text)" }}>
                          {project.name}
                        </p>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--t-text-faint)" }} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Device breakdown */}
          <div className="h-[220px] md:h-[240px] lg:h-auto lg:flex-1 lg:min-h-0">
            <DeviceBreakdown sessions={sessions} loading={loading} />
          </div>
        </div>

        {/* ── Center: Sessions (scrollable) ── */}
        <div className="lg:col-span-6 min-h-0 h-[400px] md:h-[480px] lg:h-auto md:col-span-2 lg:col-span-6">
          <RecentSessions
            sessions={sessions}
            loading={loading}
            page={sessionsPage}
            totalSessions={totalSessions}
            pageSize={PAGE_SIZE}
            onPageChange={handlePageChange}
            paginationLoading={sessionsLoading}
          />
        </div>

        {/* ── Right: Charts — evenly split ── */}
        <div className="lg:col-span-3 flex flex-col md:flex-row lg:flex-col gap-4 md:gap-5 min-h-0 md:col-span-2 lg:col-span-3">
          <div className="h-[240px] md:h-[260px] lg:h-auto lg:flex-1 lg:min-h-0 md:flex-1">
            <CreditDonut />
          </div>
          <div className="h-[220px] md:h-[260px] lg:h-auto lg:flex-1 lg:min-h-0 md:flex-1">
            <SessionsChart sessions={sessions} loading={loading} />
          </div>
        </div>
      </div>
    </div>
  );
}
