"use client";

/**
 * ReportPicker — global "Generate Report" button.
 *
 * Lives on the projects page. Click opens a popover listing all the
 * user's projects; click a project → triggers the server-side PDF
 * download for that project.
 *
 * No new backend — reuses api.downloadIntelligenceReport() with the
 * chosen project id.
 */

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Project } from "@/lib/types";
import {
  FilePdf,
  CaretDown,
  Check,
  Warning,
  Calendar,
} from "@phosphor-icons/react";

const PERIOD_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
];

interface ReportPickerProps {
  projects: Project[];
}

export default function ReportPicker({ projects }: ReportPickerProps) {
  const [open, setOpen] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [days, setDays] = useState<number>(30);
  const panelRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handler(e: MouseEvent) {
      if (!panelRef.current || !btnRef.current) return;
      if (
        panelRef.current.contains(e.target as Node) ||
        btnRef.current.contains(e.target as Node)
      ) {
        return;
      }
      setOpen(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Toast auto-dismiss
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  async function handleDownload(project: Project) {
    if (downloadingId) return;
    setDownloadingId(project.id);
    setError(null);
    try {
      const blob = await api.downloadIntelligenceReport(project.id, days);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      const slug = project.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      a.href = url;
      a.download = `galacha-${slug}-${days}d-${stamp}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setToast(`${project.name} · ${days}d report downloaded`);
      setOpen(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        disabled={projects.length === 0}
        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-medium transition-all disabled:opacity-50"
        style={{
          color: "#fff",
          background:
            "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
          boxShadow: open
            ? "0 4px 20px rgba(124,58,237,0.35)"
            : "0 2px 10px rgba(124,58,237,0.2)",
        }}
        title="Generate a PDF report for one of your projects"
      >
        <FilePdf weight="duotone" size={14} />
        Generate report
        <CaretDown
          weight="bold"
          size={10}
          style={{
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform 150ms",
          }}
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          className="absolute right-0 mt-2 rounded-xl z-50 flex flex-col overflow-hidden"
          style={{
            width: 320,
            maxHeight: 480,
            backgroundColor: "var(--t-panel-bg)",
            border: "1px solid var(--t-panel-border)",
            boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
          }}
        >
          {/* Period selector */}
          <div
            className="px-4 py-3 flex items-center gap-2"
            style={{
              borderBottom: "1px solid var(--t-panel-border)",
              backgroundColor: "var(--t-well-bg)",
            }}
          >
            <Calendar weight="duotone" size={12} style={{ color: "var(--t-glow)" }} />
            <span
              className="text-[10px] uppercase tracking-wider"
              style={{ color: "var(--t-text-muted)" }}
            >
              Period
            </span>
            <div className="flex gap-1 ml-auto">
              {PERIOD_OPTIONS.map((p) => (
                <button
                  key={p.days}
                  onClick={() => setDays(p.days)}
                  className="text-[10px] px-2 py-1 rounded transition-colors"
                  style={
                    days === p.days
                      ? {
                          color: "var(--t-glow)",
                          backgroundColor: "var(--t-panel-bg)",
                          border: "1px solid rgba(167,139,250,0.3)",
                        }
                      : { color: "var(--t-text-faint)" }
                  }
                >
                  {p.days}d
                </button>
              ))}
            </div>
          </div>

          {/* Project list header */}
          <div
            className="px-4 py-2 text-[10px] uppercase tracking-wider"
            style={{ color: "var(--t-text-faint)" }}
          >
            Choose a project ({projects.length})
          </div>

          {/* Project list */}
          <div className="overflow-y-auto flex-1 px-2 pb-2">
            {projects.length === 0 && (
              <div
                className="text-[11px] text-center py-6"
                style={{ color: "var(--t-text-faint)" }}
              >
                No projects yet. Create one first.
              </div>
            )}
            {projects.map((p) => {
              const isLoading = downloadingId === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => handleDownload(p)}
                  disabled={isLoading || downloadingId !== null}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-left transition-colors disabled:opacity-60"
                  style={{ color: "var(--t-text)", backgroundColor: "transparent" }}
                  onMouseEnter={(e) => {
                    if (!isLoading) {
                      e.currentTarget.style.backgroundColor = "var(--t-well-bg)";
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-[10px] font-bold uppercase"
                    style={{
                      background:
                        "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                      color: "#fff",
                    }}
                  >
                    {p.name.slice(0, 2)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div
                      className="text-[12px] font-medium truncate"
                      style={{ color: "var(--t-text)" }}
                    >
                      {p.name}
                    </div>
                    <div
                      className="text-[10px] truncate"
                      style={{ color: "var(--t-text-faint)" }}
                    >
                      {p.platform || "web"}
                    </div>
                  </div>
                  {isLoading ? (
                    <span
                      className="text-[10px] shrink-0"
                      style={{ color: "var(--t-glow)" }}
                    >
                      Generating…
                    </span>
                  ) : (
                    <FilePdf
                      weight="duotone"
                      size={14}
                      className="shrink-0"
                      style={{ color: "var(--t-text-faint)" }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {error && (
            <div
              className="px-4 py-2 text-[11px] flex items-start gap-1.5"
              style={{
                backgroundColor: "rgba(239,68,68,0.08)",
                color: "#ef4444",
                borderTop: "1px solid rgba(239,68,68,0.2)",
              }}
            >
              <Warning weight="duotone" size={12} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      )}

      {toast && (
        <div
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-lg flex items-center gap-2"
          style={{
            backgroundColor: "var(--t-panel-bg)",
            border: "1px solid rgba(34,197,94,0.35)",
            boxShadow: "0 10px 40px rgba(0,0,0,0.35)",
            color: "var(--t-text)",
          }}
        >
          <Check weight="bold" size={14} style={{ color: "#22c55e" }} />
          <span className="text-[12px]">{toast}</span>
        </div>
      )}
    </div>
  );
}
