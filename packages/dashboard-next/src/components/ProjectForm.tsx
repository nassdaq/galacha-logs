"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useRouter } from "next/navigation";

interface Props {
  onCreated?: () => void;
}

export default function ProjectForm({ onCreated }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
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
      const { project } = await api.createProject(name.trim());
      setName("");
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
    <div className="card glow-border animate-fade-in max-w-md">
      <h3 className="text-lg font-semibold mb-4">Create a new project</h3>

      {error && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-danger/10 border border-danger/20 text-danger text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="project-name" className="block text-sm font-medium text-dim mb-2">Project name</label>
          <input id="project-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className="input-field" placeholder="My App" autoFocus />
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? "Creating..." : "Create project"}
          </button>
          <button type="button" onClick={() => { setIsOpen(false); setError(""); }} className="btn-secondary">
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
