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

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.46c-.28 1.48-1.13 2.74-2.41 3.58v2.96h3.9c2.28-2.1 3.54-5.2 3.54-8.78z"/>
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.92l-3.9-2.96c-1.08.72-2.46 1.16-4.03 1.16-3.1 0-5.73-2.09-6.67-4.9H1.3v3.08C3.28 21.31 7.3 24 12 24z"/>
      <path fill="#FBBC05" d="M5.33 14.38A7.21 7.21 0 014.96 12c0-.83.14-1.63.37-2.38V6.54H1.3A11.97 11.97 0 000 12c0 1.93.46 3.76 1.3 5.46l4.03-3.08z"/>
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.79l3.44-3.44C17.94 1.19 15.23 0 12 0 7.3 0 3.28 2.69 1.3 6.54l4.03 3.08C6.27 6.85 8.9 4.76 12 4.76z"/>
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

type Provider = "github" | "google" | null;

export default function LoginForm() {
  const [pending, setPending] = useState<Provider>(null);

  function go(provider: Exclude<Provider, null>) {
    setPending(provider);
    window.location.href = `${API_BASE}/auth/${provider}`;
  }

  const disabled = pending !== null;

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
        onClick={() => go("github")}
        disabled={disabled}
        className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl text-[.82rem] font-semibold tracking-[.04em] transition-all duration-300 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
        style={{
          background: `linear-gradient(135deg,${T.deep},${T.glow})`,
          color: "#fff",
          border: "none",
          boxShadow: `0 4px 24px ${T.deep}40`,
        }}
        onMouseEnter={(e) => { if (!disabled) { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.boxShadow = `0 6px 30px ${T.deep}60`; } }}
        onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = `0 4px 24px ${T.deep}40`; }}
      >
        {pending === "github" ? <Spinner /> : <GitHubIcon className="w-5 h-5" />}
        {pending === "github" ? "Redirecting..." : "Sign in with GitHub"}
      </button>

      <div className="flex items-center gap-3 my-4" aria-hidden="true">
        <div className="flex-1 h-px" style={{ background: T.faint, opacity: 0.4 }} />
        <span className="text-[.7rem] uppercase tracking-[.12em]" style={{ color: T.faint }}>or</span>
        <div className="flex-1 h-px" style={{ background: T.faint, opacity: 0.4 }} />
      </div>

      <button
        onClick={() => go("google")}
        disabled={disabled}
        className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl text-[.82rem] font-semibold tracking-[.04em] transition-all duration-300 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
        style={{
          background: "rgba(167,139,250,0.08)",
          color: T.text,
          border: "1px solid rgba(167,139,250,0.25)",
          boxShadow: "0 2px 12px rgba(0,0,0,0.2)",
        }}
        onMouseEnter={(e) => { if (!disabled) { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.background = "rgba(167,139,250,0.14)"; e.currentTarget.style.borderColor = "rgba(167,139,250,0.45)"; } }}
        onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.background = "rgba(167,139,250,0.08)"; e.currentTarget.style.borderColor = "rgba(167,139,250,0.25)"; }}
      >
        {pending === "google" ? <Spinner /> : <GoogleIcon className="w-5 h-5" />}
        {pending === "google" ? "Redirecting..." : "Sign in with Google"}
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
