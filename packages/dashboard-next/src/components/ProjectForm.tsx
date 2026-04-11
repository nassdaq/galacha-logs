"use client";

import { useState, type FormEvent, useEffect } from "react";
import { api } from "@/lib/api";
import { useRouter } from "next/navigation";
import { Globe, DeviceMobile, Stack, AppleLogo, Robot, X, Plus, Sparkle } from "@phosphor-icons/react";
import type { ProjectPlatform } from "@/lib/types";

interface Props {
  onCreated?: () => void;
}

const PLATFORMS: { value: ProjectPlatform; label: string; icon: typeof Globe; description: string; available: boolean }[] = [
  { value: 'web', label: 'Web', icon: Globe, description: 'JavaScript/TypeScript', available: true },
  { value: 'react-native', label: 'React Native', icon: DeviceMobile, description: 'iOS & Android', available: true },
  { value: 'flutter', label: 'Flutter', icon: Stack, description: 'Cross-platform', available: false },
  { value: 'swift', label: 'Swift', icon: AppleLogo, description: 'Native iOS/macOS', available: false },
  { value: 'kotlin', label: 'Kotlin', icon: Robot, description: 'Native Android', available: false },
];

export default function ProjectForm({ onCreated }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<ProjectPlatform>("web");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  // Close on escape key
  useEffect(() => {
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
        setError("");
        setPlatform("web");
      }
    }
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [isOpen]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (!name.trim()) {
      setError("Project name is required");
      return;
    }

    setLoading(true);

    try {
      const { project } = await api.createProject(name.trim(), platform);
      setName("");
      setPlatform("web");
      setIsOpen(false);
      if (onCreated) {
        onCreated();
      } else {
        router.push(`/projects/${project.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(true)}
        className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-semibold transition-all duration-300"
        style={{
          background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
          color: "#fff",
          boxShadow: "0 4px 20px rgba(124,58,237,0.25)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = "translateY(-1px)";
          e.currentTarget.style.boxShadow = "0 6px 28px rgba(124,58,237,0.35)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = "translateY(0)";
          e.currentTarget.style.boxShadow = "0 4px 20px rgba(124,58,237,0.25)";
        }}
      >
        <Plus weight="duotone" size={16} />
        New project
      </button>

      {/* Modal Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: "rgba(0,0,0,0.7)", backdropFilter: "blur(8px)" }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsOpen(false);
              setError("");
              setPlatform("web");
            }
          }}
        >
          {/* Modal Content */}
          <div
            className="w-full max-w-md rounded-2xl p-6 relative animate-fade-in"
            style={{
              backgroundColor: "var(--t-panel-bg)",
              border: "1px solid var(--t-panel-border)",
              boxShadow: "0 25px 50px -12px rgba(0,0,0,0.5), 0 0 100px rgba(124,58,237,0.1)",
            }}
          >
            {/* Glow accent at top */}
            <div
              className="absolute top-0 left-1/2 -translate-x-1/2 w-32 h-1 rounded-b-full"
              style={{ background: "linear-gradient(90deg, transparent, var(--t-glow), transparent)" }}
            />

            {/* Close button */}
            <button
              onClick={() => { setIsOpen(false); setError(""); setPlatform("web"); }}
              className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
              style={{ color: "var(--t-text-muted)" }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; e.currentTarget.style.color = "var(--t-text)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; e.currentTarget.style.color = "var(--t-text-muted)"; }}
            >
              <X weight="duotone" size={16} />
            </button>

            {/* Header */}
            <div className="flex items-center gap-3 mb-6">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center"
                style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }}
              >
                <Sparkle weight="duotone" size={20} className="text-white" />
              </div>
              <div>
                <h3 className="text-[17px] font-semibold" style={{ color: "var(--t-text)" }}>
                  Create new project
                </h3>
                <p className="text-[12px]" style={{ color: "var(--t-text-muted)" }}>
                  Start recording sessions in minutes
                </p>
              </div>
            </div>

            {error && (
              <div
                className="mb-4 px-4 py-3 rounded-lg text-[13px] flex items-center gap-2"
                style={{ backgroundColor: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.2)", color: "#ef4444" }}
              >
                <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Project name */}
              <div>
                <label
                  htmlFor="project-name"
                  className="block text-[12px] font-medium mb-2"
                  style={{ color: "var(--t-text-muted)" }}
                >
                  Project name
                </label>
                <input
                  id="project-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl text-[14px] outline-none transition-all"
                  style={{
                    backgroundColor: "var(--t-well-bg)",
                    color: "var(--t-text)",
                    border: "1px solid var(--t-panel-border)",
                  }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "var(--t-glow)"; e.currentTarget.style.boxShadow = "0 0 0 3px rgba(167,139,250,0.1)"; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = "var(--t-panel-border)"; e.currentTarget.style.boxShadow = "none"; }}
                  placeholder="My awesome app"
                  autoFocus
                />
              </div>

              {/* Platform selection */}
              <div>
                <label className="block text-[12px] font-medium mb-3" style={{ color: "var(--t-text-muted)" }}>
                  Platform
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {PLATFORMS.map((p) => {
                    const Icon = p.icon;
                    const isSelected = platform === p.value;
                    const isDisabled = !p.available;

                    return (
                      <button
                        key={p.value}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => p.available && setPlatform(p.value)}
                        className="relative flex flex-col items-center gap-1.5 p-3 rounded-xl transition-all text-center"
                        style={{
                          backgroundColor: isSelected ? "rgba(167,139,250,0.1)" : "var(--t-well-bg)",
                          border: isSelected ? "1px solid var(--t-glow)" : "1px solid var(--t-panel-border)",
                          opacity: isDisabled ? 0.4 : 1,
                          cursor: isDisabled ? "not-allowed" : "pointer",
                          boxShadow: isSelected ? "0 0 0 3px rgba(167,139,250,0.1)" : "none",
                        }}
                      >
                        <Icon
                          weight="duotone"
                          size={20}
                          style={{ color: isSelected ? "var(--t-glow)" : "var(--t-text-muted)" }}
                        />
                        <span
                          className="text-[11px] font-medium"
                          style={{ color: isSelected ? "var(--t-text)" : "var(--t-text-muted)" }}
                        >
                          {p.label}
                        </span>
                        {isDisabled && (
                          <span
                            className="absolute top-1 right-1 text-[8px] px-1.5 py-0.5 rounded-md font-medium"
                            style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-faint)" }}
                          >
                            Soon
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-[13px] font-semibold transition-all disabled:opacity-60"
                  style={{
                    background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                    color: "#fff",
                  }}
                >
                  {loading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Plus weight="duotone" size={16} />
                      Create project
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => { setIsOpen(false); setError(""); setPlatform("web"); }}
                  className="px-5 py-3 rounded-xl text-[13px] font-medium transition-colors"
                  style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-hover)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "var(--t-well-bg)"; }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
