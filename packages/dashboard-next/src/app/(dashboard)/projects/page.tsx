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
  Key,
  Copy,
  Check,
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
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    try {
      const data = await api.getProjects();
      setProjects(data.projects);
      if (data.projects.length > 0 && !selectedProject) {
        setSelectedProject(data.projects[0]);
      }
    } catch {
      // handled by API client
    } finally {
      setLoading(false);
    }
  }, [selectedProject]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const handleCopyKey = async (project: Project) => {
    try {
      await navigator.clipboard.writeText(project.api_key);
      setCopiedId(project.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      /* clipboard not available */
    }
  };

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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 min-h-0">
          {/* Left: Project list */}
          <div className="lg:col-span-5 flex flex-col min-h-0">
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
                  const isSelected = selectedProject?.id === project.id;
                  const currentUser = getUser();
                  const isShared = currentUser && project.user_id !== currentUser.user_id;

                  return (
                    <button
                      key={project.id}
                      onClick={() => setSelectedProject(project)}
                      className="w-full flex items-center gap-3 py-3 px-2 rounded-lg transition-all text-left"
                      style={{
                        borderBottom: idx < projects.length - 1 ? "1px solid var(--t-separator)" : "none",
                        backgroundColor: isSelected ? "var(--t-well-bg)" : "transparent",
                      }}
                      onMouseEnter={(e) => {
                        if (!isSelected) e.currentTarget.style.backgroundColor = "var(--t-hover)";
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) e.currentTarget.style.backgroundColor = "transparent";
                      }}
                    >
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          background: isSelected
                            ? "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))"
                            : "var(--t-well-bg)",
                        }}
                      >
                        <span
                          className="text-[13px] font-semibold"
                          style={{ color: isSelected ? "#fff" : "var(--t-text-muted)" }}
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
                        className="w-4 h-4 shrink-0 transition-transform"
                        style={{
                          color: isSelected ? "var(--t-glow)" : "var(--t-text-faint)",
                          transform: isSelected ? "translateX(2px)" : "none",
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Selected project detail */}
          <div className="lg:col-span-7 flex flex-col gap-5 min-h-0">
            {selectedProject && (
              <>
                {/* Quick info */}
                <div
                  className="rounded-2xl p-5"
                  style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
                >
                  <h3
                    className="text-[12px] font-medium uppercase tracking-wider mb-4"
                    style={{ color: "var(--t-text-muted)" }}
                  >
                    Project Details
                  </h3>

                  <div className="space-y-4">
                    {/* API Key row */}
                    <div className="flex items-center gap-3">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                        style={{ backgroundColor: "var(--t-well-bg)" }}
                      >
                        <Key className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>API Key</p>
                        <p
                          className="text-[13px] font-mono truncate"
                          style={{ color: "var(--t-text)" }}
                        >
                          {selectedProject.api_key.slice(0, 12)}...{selectedProject.api_key.slice(-8)}
                        </p>
                      </div>
                      <button
                        onClick={() => handleCopyKey(selectedProject)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                        style={{ backgroundColor: "var(--t-well-bg)" }}
                        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "var(--t-well-bg)"; }}
                      >
                        {copiedId === selectedProject.id ? (
                          <Check className="w-3.5 h-3.5" style={{ color: "#2a9d8f" }} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" style={{ color: "var(--t-text-muted)" }} />
                        )}
                      </button>
                    </div>

                    {/* Created date */}
                    <div className="flex items-center gap-3">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                        style={{ backgroundColor: "var(--t-well-bg)" }}
                      >
                        <Calendar className="w-4 h-4" style={{ color: "#d69e2e" }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Created</p>
                        <p className="text-[13px]" style={{ color: "var(--t-text)" }}>
                          {formatDate(selectedProject.created_at)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* SDK Snippet */}
                <div
                  className="rounded-2xl p-5"
                  style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
                >
                  <h3
                    className="text-[12px] font-medium uppercase tracking-wider mb-4"
                    style={{ color: "var(--t-text-muted)" }}
                  >
                    Quick Start
                  </h3>
                  <p className="text-[12px] mb-3 leading-relaxed" style={{ color: "var(--t-text-muted)" }}>
                    Paste this snippet before the closing <code className="font-mono px-1 py-0.5 rounded text-[11px]" style={{ backgroundColor: "var(--t-well-bg)" }}>&lt;/body&gt;</code> tag of your HTML:
                  </p>
                  <pre
                    className="rounded-xl p-4 font-mono text-[12px] leading-relaxed overflow-x-auto"
                    style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-secondary)" }}
                  >
{`<script src="https://sdk.galacha.me/sdk/latest/galacha.umd.js"></script>
<script>
  Galacha.init({
    projectKey: '${selectedProject.api_key}',
    // identifier: 'user@email.com',  // optional
    // traits: { plan: 'pro' },        // optional
  });
</script>`}
                  </pre>
                </div>

                {/* View sessions link */}
                <Link
                  href={`/projects/${selectedProject.id}`}
                  className="rounded-2xl p-4 flex items-center justify-between group transition-colors"
                  style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "var(--t-panel-bg)"; }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center"
                      style={{ backgroundColor: "var(--t-well-bg)" }}
                    >
                      <Play className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
                    </div>
                    <div>
                      <p className="text-[13px] font-medium" style={{ color: "var(--t-text)" }}>
                        View Sessions
                      </p>
                      <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                        Browse and replay recorded sessions
                      </p>
                    </div>
                  </div>
                  <ChevronRight
                    className="w-4 h-4 transition-transform group-hover:translate-x-1"
                    style={{ color: "var(--t-text-faint)" }}
                  />
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
