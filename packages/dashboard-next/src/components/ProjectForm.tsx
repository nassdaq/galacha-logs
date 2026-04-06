"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useRouter } from "next/navigation";
import { Globe, Smartphone, Layers, Apple, Bot } from "lucide-react";
import type { ProjectPlatform } from "@/lib/types";

interface Props {
  onCreated?: () => void;
}

const PLATFORMS: { value: ProjectPlatform; label: string; icon: typeof Globe; description: string; available: boolean }[] = [
  { value: 'web', label: 'Web', icon: Globe, description: 'JavaScript/TypeScript', available: true },
  { value: 'react-native', label: 'React Native', icon: Smartphone, description: 'iOS & Android', available: false },
  { value: 'flutter', label: 'Flutter', icon: Layers, description: 'Cross-platform', available: false },
  { value: 'swift', label: 'Swift', icon: Apple, description: 'Native iOS/macOS', available: false },
  { value: 'kotlin', label: 'Kotlin', icon: Bot, description: 'Native Android', available: false },
];

export default function ProjectForm({ onCreated }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState<ProjectPlatform>("web");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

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

  if (!isOpen) {
    return (
      <button onClick={() => setIsOpen(true)} className="btn-primary">
        <span className="flex items-center gap-2">
          <svg className="w-4 h-4" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M8 3v10M3 8h10" />
          </svg>
          New project
        </span>
      </button>
    );
  }

  return (
    <div className="card glow-border animate-fade-in max-w-lg">
      <h3 className="text-lg font-semibold mb-4">Create a new project</h3>

      {error && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-danger/10 border border-danger/20 text-danger text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="project-name" className="block text-sm font-medium text-dim mb-2">Project name</label>
          <input id="project-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className="input-field" placeholder="My App" autoFocus />
        </div>

        <div>
          <label className="block text-sm font-medium text-dim mb-3">Platform</label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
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
                  className={`
                    relative flex flex-col items-center gap-1.5 p-3 rounded-lg border transition-all text-center
                    ${isDisabled
                      ? 'border-border/50 opacity-50 cursor-not-allowed'
                      : isSelected
                        ? 'border-primary bg-primary/10 ring-2 ring-primary/30'
                        : 'border-border hover:border-primary/50 hover:bg-primary/5'
                    }
                  `}
                >
                  <Icon className={`w-5 h-5 ${isDisabled ? 'text-dim' : isSelected ? 'text-primary' : 'text-secondary'}`} />
                  <span className={`text-sm font-medium ${isDisabled ? 'text-dim' : ''}`}>{p.label}</span>
                  <span className="text-[10px] text-dim leading-tight">{p.description}</span>
                  {isDisabled && (
                    <span className="absolute top-1.5 right-1.5 text-[8px] px-1 py-0.5 rounded bg-border/50 text-dim font-medium">
                      Soon
                    </span>
                  )}
                  {isSelected && p.available && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-primary" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? "Creating..." : "Create project"}
          </button>
          <button type="button" onClick={() => { setIsOpen(false); setError(""); setPlatform("web"); }} className="btn-secondary">
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
