"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { Session, SessionsResponse } from "@/lib/types";

interface Props {
  projectId: string;
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);

  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

function formatTimeAgo(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

export default function SessionTable({ projectId }: Props) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const limit = 20;

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data: SessionsResponse = await api.getSessions(projectId, page, limit);
      setSessions(data.sessions);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    } finally {
      setLoading(false);
    }
  }, [projectId, page]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const totalPages = Math.ceil(total / limit);

  if (loading && sessions.length === 0) {
    return (
      <div className="card">
        <div className="space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 animate-pulse">
              <div className="h-4 bg-surface-3 rounded w-16" />
              <div className="h-4 bg-surface-3 rounded flex-1" />
              <div className="h-4 bg-surface-3 rounded w-20" />
              <div className="h-4 bg-surface-3 rounded w-12" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card border-danger/20">
        <div className="text-center py-8">
          <p className="text-danger mb-4">{error}</p>
          <button onClick={loadSessions} className="btn-secondary">Try again</button>
        </div>
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="card">
        <div className="text-center py-16">
          <div className="w-16 h-16 rounded-2xl bg-surface-2 flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-dim" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </div>
          <h3 className="text-lg font-semibold mb-2">No sessions yet</h3>
          <p className="text-dim text-sm max-w-sm mx-auto">
            Install the Galacha recording snippet on your site to start capturing sessions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="card p-0 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-surface-3">
              <th className="text-left text-xs font-semibold text-dim uppercase tracking-wider px-6 py-4">Session</th>
              <th className="text-left text-xs font-semibold text-dim uppercase tracking-wider px-6 py-4">Duration</th>
              <th className="text-left text-xs font-semibold text-dim uppercase tracking-wider px-6 py-4">Events</th>
              <th className="text-left text-xs font-semibold text-dim uppercase tracking-wider px-6 py-4">Segments</th>
              <th className="text-left text-xs font-semibold text-dim uppercase tracking-wider px-6 py-4">Started</th>
              <th className="px-6 py-4" />
            </tr>
          </thead>
          <tbody>
            {sessions.map((session, i) => {
              const durationMs =
                session.end_time && session.start_time
                  ? new Date(session.end_time).getTime() - new Date(session.start_time).getTime()
                  : 0;

              return (
                <tr key={session.id} className="border-b border-surface-3/50 hover:bg-surface-2/50 transition-colors group" style={{ animationDelay: `${i * 30}ms` }}>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-2 h-2 rounded-full bg-glow shrink-0" />
                      <span className="font-mono text-sm text-lite truncate max-w-[180px]">
                        {session.id.slice(0, 8)}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span className="font-mono text-sm">{formatDuration(durationMs)}</span>
                  </td>
                  <td className="px-6 py-4">
                    <span className="text-sm text-dim">{session.total_events}</span>
                  </td>
                  <td className="px-6 py-4">
                    <span className="text-sm text-dim">{session.segment_count}</span>
                  </td>
                  <td className="px-6 py-4">
                    <span className="text-sm text-dim">{formatTimeAgo(session.start_time)}</span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <Link
                      href={`/sessions/${session.id}`}
                      className="inline-flex items-center gap-1.5 text-sm text-glow opacity-0 group-hover:opacity-100 transition-opacity font-medium"
                    >
                      Replay
                      <svg className="w-3.5 h-3.5" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M6 12l4-4-4-4" />
                      </svg>
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between px-6 py-4 border-t border-surface-3">
          <span className="text-sm text-dim">
            Showing {(page - 1) * limit + 1}--{Math.min(page * limit, total)} of {total}
          </span>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="btn-secondary text-sm px-3 py-1.5 disabled:opacity-30">
              Prev
            </button>
            <span className="text-sm text-dim font-mono px-2">{page} / {totalPages}</span>
            <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} className="btn-secondary text-sm px-3 py-1.5 disabled:opacity-30">
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
