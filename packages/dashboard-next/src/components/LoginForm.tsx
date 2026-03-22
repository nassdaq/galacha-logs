"use client";

import { useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

const T = {
  glow: "#a78bfa",
  deep: "#7c3aed",
  text: "#e5e7eb",
  muted: "#6b7280",
  faint: "#4b5563",
} as const;

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="w-5 h-5 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity=".25" />
      <path d="M12 2a10 10 0 019.17 6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export default function LoginForm() {
  const [loading, setLoading] = useState(false);

  function handleGitHub() {
    setLoading(true);
    window.location.href = `${API_BASE}/auth/github`;
  }

  return (
    <div>
      <h2
        className="text-[1.4rem] font-bold mb-1.5 tracking-tight"
        style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}
      >
        Welcome <span style={{ color: T.glow }}>back</span>
      </h2>
      <p className="text-[.8rem] mb-7" style={{ color: T.muted }}>
        Sign in to your Galacha Logs account.
      </p>

      <button
        onClick={handleGitHub}
        disabled={loading}
        className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl text-[.82rem] font-semibold tracking-[.04em] transition-all duration-300 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
        style={{
          background: `linear-gradient(135deg,${T.deep},${T.glow})`,
          color: "#fff",
          border: "none",
          boxShadow: `0 4px 24px ${T.deep}40`,
        }}
        onMouseEnter={(e) => { if (!loading) { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.boxShadow = `0 6px 30px ${T.deep}60`; } }}
        onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = `0 4px 24px ${T.deep}40`; }}
      >
        {loading ? <Spinner /> : <GitHubIcon className="w-5 h-5" />}
        {loading ? "Redirecting..." : "Sign in with GitHub"}
      </button>

      <p className="mt-7 text-center text-[.75rem]" style={{ color: T.faint }}>
        Don&apos;t have an account?{" "}
        <a
          href="/register"
          className="font-medium transition-colors duration-200 no-underline"
          style={{ color: T.glow }}
          onMouseEnter={(e) => { e.currentTarget.style.color = "#c4b5fd"; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = T.glow; }}
        >
          Create one
        </a>
      </p>
    </div>
  );
}
