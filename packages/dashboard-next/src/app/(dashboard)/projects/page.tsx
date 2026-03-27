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
} from "lucide-react";

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const loadProjects = useCallback(async () => {
    try {
      const data = await api.getProjects();
      setProjects(data.projects);
    } catch {
      // handled by API client
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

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
            Manage your recording projects and API keys
          </p>
        </div>
        <ProjectForm onCreated={loadProjects} />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 min-h-0">
          {/* Skeleton list */}
          <div className="lg:col-span-5">
            <div
              className="rounded-2xl p-5"
              style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
            >
              <div className="space-y-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse py-3">
                    <div className="w-10 h-10 rounded-xl" style={{ backgroundColor: "var(--t-skeleton)" }} />
                    <div className="flex-1">
                      <div className="h-4 rounded w-28 mb-1.5" style={{ backgroundColor: "var(--t-skeleton)" }} />
                      <div className="h-3 rounded w-20" style={{ backgroundColor: "var(--t-skeleton)" }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          {/* Skeleton detail */}
          <div className="lg:col-span-7">
            <div
              className="rounded-2xl p-5 h-[178px] animate-pulse"
              style={{ backgroundColor: "var(--t-skeleton)" }}
            />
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
        /* Main layout */
        <div className="flex-1 min-h-0">
          <div
            className="rounded-2xl p-5 flex-1 flex flex-col min-h-0"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <h3
              className="text-[12px] font-medium uppercase tracking-wider mb-4 shrink-0"
              style={{ color: "var(--t-text-muted)" }}
            >
              All Projects ({projects.length})
            </h3>

            <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
              {projects.map((project, idx) => {
                const currentUser = getUser();
                const isShared = currentUser && project.user_id !== currentUser.user_id;

                  return (
                    <Link
                      key={project.id}
                      href={`/projects/${project.id}`}
                      className="w-full flex items-center gap-3 py-3 px-2 rounded-lg transition-all text-left no-underline"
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
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: "var(--t-well-bg)" }}
                      >
                        <span
                          className="text-[13px] font-semibold"
                          style={{ color: "var(--t-text-muted)" }}
                        >
                          {project.name.charAt(0).toUpperCase()}
                        </span>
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
                        className="w-4 h-4 shrink-0"
                        style={{ color: "var(--t-text-faint)" }}
                      />
                    </Link>
                  );
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
