"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useRouter } from "next/navigation";
import type { ProjectPlatform } from "@/lib/types";

interface Props {
  onCreated?: () => void;
}

const PLATFORMS: { value: ProjectPlatform; label: string; icon: string; description: string }[] = [
  { value: 'web', label: 'Web', icon: '🌐', description: 'JavaScript/TypeScript websites' },
  { value: 'react-native', label: 'React Native', icon: '⚛️', description: 'iOS & Android with React' },
  { value: 'flutter', label: 'Flutter', icon: '🦋', description: 'Cross-platform with Dart' },
  { value: 'swift', label: 'Swift', icon: '🍎', description: 'Native iOS/macOS' },
  { value: 'kotlin', label: 'Kotlin', icon: '🤖', description: 'Native Android' },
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
            {PLATFORMS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPlatform(p.value)}
                className={`
                  relative flex flex-col items-center gap-1.5 p-3 rounded-lg border transition-all text-center
                  ${platform === p.value
                    ? 'border-primary bg-primary/10 ring-2 ring-primary/30'
                    : 'border-border hover:border-primary/50 hover:bg-primary/5'
                  }
                `}
              >
                <span className="text-xl">{p.icon}</span>
                <span className="text-sm font-medium">{p.label}</span>
                <span className="text-[10px] text-dim leading-tight">{p.description}</span>
                {platform === p.value && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-primary" />
                )}
              </button>
            ))}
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
