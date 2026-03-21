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
  ExternalLink,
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

  const creditPct =
    credits && credits.credits > 0
      ? Math.round((credits.remaining / credits.credits) * 100)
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

      <div className="flex flex-col gap-5 flex-1 min-h-0 overflow-y-auto pb-6">
        {/* Account Section */}
        <div
          className="rounded-2xl p-6"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <h3
            className="text-[12px] font-medium uppercase tracking-wider mb-5"
            style={{ color: "var(--t-text-muted)" }}
          >
            Account
          </h3>

          <div className="space-y-4">
            {/* Avatar + name — centered */}
            <div className="flex flex-col items-center gap-3 pb-4" style={{ borderBottom: "1px solid var(--t-separator)" }}>
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center"
                style={{
                  background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                }}
              >
                <User className="w-7 h-7 text-white" />
              </div>
              <div className="text-center">
                <p className="text-[16px] font-semibold" style={{ color: "var(--t-text)" }}>
                  {user?.name || user?.email?.split("@")[0] || "User"}
                </p>
                <p className="text-[12px] mt-0.5" style={{ color: "var(--t-text-faint)" }}>
                  Free Plan
                </p>
              </div>
            </div>

            {/* Email */}
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: "var(--t-well-bg)" }}
              >
                <Mail className="w-4 h-4" style={{ color: "var(--t-glow)" }} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Email</p>
                <p className="text-[13px]" style={{ color: "var(--t-text)" }}>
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
                <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>User ID</p>
                <p className="text-[13px] font-mono" style={{ color: "var(--t-text)" }}>
                  {user?.user_id?.slice(0, 8) || "—"}...
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Credits — centered donut */}
        <div
          className="rounded-2xl p-6"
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

              {/* 3-column stats */}
              <div className="grid grid-cols-3 gap-6 w-full max-w-sm">
                <div className="text-center">
                  <p
                    className="text-[20px] font-semibold"
                    style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}
                  >
                    {credits.credits.toLocaleString()}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Total</p>
                </div>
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
                    {(credits.credits - credits.remaining).toLocaleString()}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>Used</p>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-center" style={{ color: "var(--t-text-faint)" }}>
              Unable to load credit information.
            </p>
          )}
        </div>

        {/* Pricing Tiers */}
        <div
          className="rounded-2xl p-6"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <h3
            className="text-[12px] font-medium uppercase tracking-wider mb-5"
            style={{ color: "var(--t-text-muted)" }}
          >
            Pricing Tiers
          </h3>

          <div className="space-y-2">
            {[
              { name: "Free", range: "0 – 2,000", price: "TZS 0", active: credits ? credits.used <= 2000 : true, jp: "無" },
              { name: "Starter", range: "2,001 – 10,000", price: "TZS 4/session", active: credits ? credits.used > 2000 && credits.used <= 10000 : false, jp: "初" },
              { name: "Growth", range: "10,001 – 50,000", price: "TZS 3/session", active: credits ? credits.used > 10000 && credits.used <= 50000 : false, jp: "成" },
              { name: "Scale", range: "50,001+", price: "TZS 2/session", active: credits ? credits.used > 50000 : false, jp: "拡" },
            ].map((tier) => (
              <div
                key={tier.name}
                className="rounded-xl px-4 py-3 flex items-center justify-between"
                style={{
                  backgroundColor: tier.active ? "var(--t-glow-faint, rgba(167,139,250,0.06))" : "var(--t-well-bg)",
                  border: tier.active ? "1px solid var(--t-glow)" : "1px solid transparent",
                }}
              >
                <div className="flex items-center gap-3">
                  <span
                    className="text-[14px] font-bold w-6 text-center"
                    style={{ fontFamily: "'Noto Serif JP',serif", color: tier.active ? "var(--t-glow)" : "var(--t-text-faint)" }}
                  >
                    {tier.jp}
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold" style={{ color: "var(--t-text)" }}>
                      {tier.name}
                      {tier.active && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full font-medium" style={{ backgroundColor: "var(--t-glow)", color: "#fff" }}>
                          Current
                        </span>
                      )}
                    </p>
                    <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>{tier.range} sessions</p>
                  </div>
                </div>
                <p className="text-[13px] font-medium" style={{ color: tier.active ? "var(--t-glow)" : "var(--t-text-muted)" }}>
                  {tier.price}
                </p>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-center gap-3 mt-4">
            <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
              First 2,000 sessions always free.
            </p>
            <a
              href="/upgrade"
              className="px-4 py-1.5 rounded-lg text-[11px] font-medium no-underline transition-colors"
              style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
            >
              Buy More
            </a>
          </div>
        </div>

        {/* Danger Zone */}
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
  );
}
