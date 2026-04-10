"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { getUser, clearAuth } from "@/lib/auth";
import type { CreditsResponse } from "@/lib/types";
import {
  User,
  Mail,
  Shield,
  LogOut,
  Check,
  Infinity as InfinityIcon,
  Zap,
  Globe,
} from "lucide-react";

export default function SettingsPage() {
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const user = typeof window !== "undefined" ? getUser() : null;

  useEffect(() => {
    api
      .getCredits()
      .then(setCredits)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleSignOut = () => {
    clearAuth();
    window.location.href = "/login";
  };

  const creditTotal = credits?.total ?? credits?.credits ?? 0;
  const creditPct =
    credits && creditTotal > 0
      ? Math.round((credits.remaining / creditTotal) * 100)
      : 0;

  // Donut chart
  const r = 54;
  const circumference = 2 * Math.PI * r;
  const arcLength = (creditPct / 100) * circumference;

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      {/* Header */}
      <div className="mb-6 shrink-0">
        <h1
          className="text-[22px] font-semibold tracking-tight"
          style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}
        >
          Settings
        </h1>
        <p className="text-[13px] mt-1" style={{ color: "var(--t-text-muted)" }}>
          Manage your account and preferences
        </p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto pb-6">
        {/* 3-col grid on lg+: Account | Credits | Pricing, Danger footer full-width */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5">
          {/* Account */}
          <div className="lg:col-span-4">
            <div
              className="rounded-2xl p-6 h-full"
              style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
            >
              <h3
                className="text-[12px] font-medium uppercase tracking-wider mb-5"
                style={{ color: "var(--t-text-muted)" }}
              >
                Account
              </h3>

              {/* Avatar + name */}
              <div className="flex flex-col items-center gap-3 pb-5 mb-4" style={{ borderBottom: "1px solid var(--t-separator)" }}>
                {user?.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatar_url}
                    alt={user.name || "avatar"}
                    className="w-24 h-24 rounded-2xl object-cover"
                    style={{ boxShadow: "0 0 0 2px var(--t-glow), 0 8px 24px rgba(139,92,246,0.25)" }}
                  />
                ) : (
                  <div
                    className="w-24 h-24 rounded-2xl flex items-center justify-center"
                    style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }}
                  >
                    <User className="w-10 h-10 text-white" />
                  </div>
                )}
                <div className="text-center">
                  <p className="text-[16px] font-semibold" style={{ color: "var(--t-text)" }}>
                    {user?.name || user?.email?.split("@")[0] || "User"}
                  </p>
                  <p className="text-[11px] mt-1" style={{ color: "var(--t-text-faint)" }}>
                    Pay-as-you-go
                  </p>
                </div>
              </div>

              {/* Email */}
              <div className="flex items-center gap-3 mb-3">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: "var(--t-well-bg)" }}
                >
                  <Mail className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>Email</p>
                  <p className="text-[13px] truncate" style={{ color: "var(--t-text)" }}>
                    {user?.email || "—"}
                  </p>
                </div>
              </div>

              {/* User ID */}
              <div className="flex items-center gap-3">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: "var(--t-well-bg)" }}
                >
                  <Shield className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>User ID</p>
                  <p className="text-[13px] font-mono truncate" style={{ color: "var(--t-text)" }}>
                    {user?.user_id?.slice(0, 8) || "—"}…
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Credits donut */}
          <div className="lg:col-span-4">
            <div
              className="rounded-2xl p-6 h-full"
              style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
            >
          <h3
            className="text-[12px] font-medium uppercase tracking-wider mb-5"
            style={{ color: "var(--t-text-muted)" }}
          >
            Usage & Credits
          </h3>

          {loading ? (
            <div className="flex flex-col items-center gap-4 animate-pulse py-4">
              <div className="w-[140px] h-[140px] rounded-full" style={{ backgroundColor: "var(--t-skeleton)" }} />
              <div className="h-3 rounded w-32" style={{ backgroundColor: "var(--t-skeleton)" }} />
            </div>
          ) : credits ? (
            <div className="flex flex-col items-center">
              {/* Donut */}
              <div className="relative mb-5">
                <svg width="140" height="140" viewBox="0 0 140 140">
                  <circle
                    cx="70" cy="70" r={r}
                    fill="none"
                    stroke="var(--t-donut-track)"
                    strokeWidth="14"
                  />
                  <circle
                    cx="70" cy="70" r={r}
                    fill="none"
                    stroke="var(--t-glow)"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray={`${arcLength} ${circumference - arcLength}`}
                    transform="rotate(-90 70 70)"
                    style={{ filter: "drop-shadow(0 0 8px var(--t-donut-glow))", transition: "stroke-dasharray 0.6s ease" }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[24px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                    {creditPct}%
                  </span>
                  <span className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>remaining</span>
                </div>
              </div>

              {/* Remaining/Used/Total row */}
              <div className="grid grid-cols-3 gap-6 w-full max-w-sm mb-5">
                <div className="text-center">
                  <p
                    className="text-[20px] font-semibold"
                    style={{ fontFamily: "Montserrat", color: "var(--t-glow)" }}
                  >
                    {credits.remaining.toLocaleString()}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Remaining</p>
                </div>
                <div className="text-center">
                  <p
                    className="text-[20px] font-semibold"
                    style={{ fontFamily: "Montserrat", color: "var(--t-text-secondary)" }}
                  >
                    {credits.used.toLocaleString()}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Used</p>
                </div>
                <div className="text-center">
                  <p
                    className="text-[20px] font-semibold"
                    style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}
                  >
                    {creditTotal.toLocaleString()}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Total</p>
                </div>
              </div>

              {/* Granted + Purchased breakdown */}
              {((credits.granted ?? 0) > 0 || (credits.purchased ?? 0) > 0) && (
                <div className="grid grid-cols-2 gap-3 w-full max-w-sm">
                  <div className="rounded-xl px-4 py-3" style={{ backgroundColor: "var(--t-well-bg)", border: "1px solid var(--t-separator)" }}>
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="text-[10px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>Free / Granted</span>
                    </div>
                    <p className="text-[16px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
                      {(credits.granted ?? 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl px-4 py-3" style={{ backgroundColor: "var(--t-well-bg)", border: "1px solid var(--t-separator)" }}>
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="text-[10px] uppercase tracking-wider" style={{ color: "var(--t-text-faint)" }}>Purchased</span>
                    </div>
                    <p className="text-[16px] font-semibold" style={{ fontFamily: "Montserrat", color: "var(--t-glow)" }}>
                      {(credits.purchased ?? 0).toLocaleString()}
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-center" style={{ color: "var(--t-text-faint)" }}>
              Unable to load credit information.
            </p>
          )}
        </div>
          </div>

          {/* Pricing */}
          <div className="lg:col-span-4">
            <div
              className="rounded-2xl p-6 h-full"
              style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
            >
          <h3
            className="text-[12px] font-medium uppercase tracking-wider mb-4"
            style={{ color: "var(--t-text-muted)" }}
          >
            Pricing
          </h3>

          {/* Free trial — one-time */}
          <div
            className="rounded-xl px-4 py-3 mb-3 flex items-center justify-between"
            style={{ backgroundColor: "rgba(167,139,250,0.06)", border: "1px solid var(--t-glow)" }}
          >
            <div>
              <p className="text-[13px] font-semibold" style={{ color: "var(--t-text)" }}>
                2,000 free sessions
                <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full font-medium" style={{ backgroundColor: "var(--t-glow)", color: "#fff" }}>
                  Free trial
                </span>
              </p>
              <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>One-time, no card needed</p>
            </div>
            <p className="text-[14px] font-bold" style={{ color: "var(--t-glow)" }}>Free</p>
          </div>

          {/* Sliding scale */}
          <div className="grid grid-cols-3 gap-1.5 text-center mb-3">
            {[
              { n: "10K", r: "2.50" },
              { n: "50K", r: "2.00" },
              { n: "100K", r: "1.50" },
            ].map((e) => (
              <div key={e.n} className="rounded-lg py-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                <p className="text-[13px] font-bold" style={{ color: "var(--t-text)" }}>{e.n}</p>
                <p className="text-[10px]" style={{ color: "var(--t-glow)" }}>TZS {e.r}/ea</p>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-center gap-3 mt-3 mb-4">
            <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
              Buy more → pay less per session
            </p>
            <a
              href="/upgrade"
              className="px-4 py-1.5 rounded-lg text-[11px] font-medium no-underline transition-colors"
              style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
            >
              Buy More
            </a>
          </div>

          {/* What's included */}
          <div className="pt-4" style={{ borderTop: "1px solid var(--t-separator)" }}>
            <p className="text-[10px] uppercase tracking-wider mb-3" style={{ color: "var(--t-text-faint)" }}>
              Included in every plan
            </p>
            <div className="space-y-2">
              {[
                { icon: InfinityIcon, text: "Unlimited projects" },
                { icon: Zap, text: "Full session replay + errors" },
                { icon: Globe, text: "Web, React Native, Flutter" },
                { icon: Check, text: "30-day data retention" },
              ].map((f) => (
                <div key={f.text} className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: "rgba(139,92,246,0.1)" }}>
                    <f.icon className="w-3 h-3" style={{ color: "var(--t-glow)" }} />
                  </div>
                  <span className="text-[11px]" style={{ color: "var(--t-text-muted)" }}>{f.text}</span>
                </div>
              ))}
            </div>
          </div>
            </div>
          </div>

          {/* Danger Zone — full width footer */}
          <div className="lg:col-span-12">
            <div
              className="rounded-2xl p-6"
              style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid rgba(229, 62, 62, 0.15)" }}
            >
              <h3
                className="text-[12px] font-medium uppercase tracking-wider mb-5"
                style={{ color: "#e53e3e" }}
              >
                Danger Zone
              </h3>

              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[13px] font-medium" style={{ color: "var(--t-text)" }}>
                    Sign Out
                  </p>
                  <p className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>
                    Log out of your account on this device
                  </p>
                </div>
                <button
                  onClick={handleSignOut}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-colors"
                  style={{
                    backgroundColor: "rgba(229, 62, 62, 0.1)",
                    color: "#e53e3e",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "rgba(229, 62, 62, 0.2)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "rgba(229, 62, 62, 0.1)"; }}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
