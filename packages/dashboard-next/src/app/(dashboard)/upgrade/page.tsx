"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import type { CreditsResponse } from "@/lib/types";
import { ArrowLeft, Zap, Check, Mail } from "lucide-react";
import Link from "next/link";

const mono = { fontFamily: "Montserrat, system-ui, sans-serif" };

function calcPrice(sessions: number): { total: number; breakdown: { tier: string; sessions: number; rate: number; subtotal: number }[] } {
  const breakdown: { tier: string; sessions: number; rate: number; subtotal: number }[] = [];
  let remaining = sessions;

  // Starter: first 8,000 at TZS 4
  if (remaining > 0) {
    const n = Math.min(remaining, 8_000);
    breakdown.push({ tier: "Starter", sessions: n, rate: 4, subtotal: n * 4 });
    remaining -= n;
  }

  // Growth: next 40,000 at TZS 3
  if (remaining > 0) {
    const n = Math.min(remaining, 40_000);
    breakdown.push({ tier: "Growth", sessions: n, rate: 3, subtotal: n * 3 });
    remaining -= n;
  }

  // Scale: rest at TZS 2
  if (remaining > 0) {
    breakdown.push({ tier: "Scale", sessions: remaining, rate: 2, subtotal: remaining * 2 });
  }

  return { total: breakdown.reduce((s, b) => s + b.subtotal, 0), breakdown };
}

function getTierName(sessions: number): string {
  if (sessions <= 8_000) return "Starter";
  if (sessions <= 48_000) return "Growth";
  return "Scale";
}

const QUICK = [500, 1_000, 5_000, 10_000, 25_000, 50_000];

export default function UpgradePage() {
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [sessions, setSessions] = useState(1_000);
  const [inputVal, setInputVal] = useState("1,000");
  const [phone, setPhone] = useState("");
  const [purchasing, setPurchasing] = useState(false);
  const [result, setResult] = useState<{
    status: string;
    reference: string;
    amount: number;
    sessions: number;
    payment_url?: string;
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getCredits().then(setCredits).catch(() => {});
  }, []);

  const isCustom = sessions > 99_999;
  const { total, breakdown } = calcPrice(sessions);

  const handleInputChange = (val: string) => {
    const raw = val.replace(/[^0-9]/g, "");
    const num = parseInt(raw) || 0;
    setInputVal(num > 0 ? num.toLocaleString() : "");
    setSessions(num);
  };

  const handleQuick = (n: number) => {
    setSessions(n);
    setInputVal(n.toLocaleString());
  };

  const handlePurchase = async () => {
    if (sessions < 500) {
      setError("Minimum 500 sessions");
      return;
    }
    if (sessions > 99_999) {
      return; // custom — shouldn't reach here
    }
    if (!phone || phone.length < 9) {
      setError("Enter a valid phone number");
      return;
    }
    setError("");
    setPurchasing(true);
    try {
      const formatted = phone.startsWith("+") ? phone : phone.startsWith("0") ? "+255" + phone.slice(1) : "+255" + phone;
      const resp = await api.purchaseSessions({
        sessions,
        phone: formatted,
        payment_type: "mobile",
      });
      setResult({
        status: resp.status,
        reference: resp.reference,
        amount: resp.amount,
        sessions,
        payment_url: resp.payment_url,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setPurchasing(false);
    }
  };

  // ── Success screen ──
  if (result) {
    return (
      <div className="animate-fade-in flex flex-col items-center justify-center flex-1 min-h-0">
        <div className="max-w-sm w-full mx-4 text-center">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-5"
            style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }}
          >
            <Check className="w-7 h-7 text-white" />
          </div>
          <h2 className="text-[18px] font-semibold mb-2" style={{ ...mono, color: "var(--t-text)" }}>
            Payment Initiated
          </h2>
          <p className="text-[13px] mb-1" style={{ color: "var(--t-text-muted)" }}>
            Check your phone for the USSD prompt to confirm.
          </p>
          <p className="text-[12px] mb-1" style={{ color: "var(--t-text)" }}>
            {result.sessions.toLocaleString()} sessions · TZS {result.amount.toLocaleString()}
          </p>
          <p className="text-[11px] mb-6" style={{ color: "var(--t-text-faint)" }}>
            Ref: {result.reference.slice(0, 12)}…
          </p>
          {result.payment_url && (
            <a
              href={result.payment_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block px-6 py-2.5 rounded-lg text-[12px] font-medium no-underline mb-4"
              style={{ background: "var(--t-glow)", color: "#fff" }}
            >
              Complete on Web
            </a>
          )}
          <div className="flex gap-2 justify-center">
            <Link
              href="/dashboard"
              className="px-5 py-2 rounded-lg text-[12px] font-medium no-underline"
              style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-separator)" }}
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      {/* Header */}
      <div className="mb-6 shrink-0 flex items-center gap-3">
        <Link
          href="/settings"
          className="w-8 h-8 rounded-lg flex items-center justify-center no-underline transition-colors"
          style={{ backgroundColor: "var(--t-well-bg)" }}
        >
          <ArrowLeft className="w-4 h-4" style={{ color: "var(--t-text-muted)" }} />
        </Link>
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight" style={{ ...mono, color: "var(--t-text)" }}>
            Buy Sessions
          </h1>
          <p className="text-[12px]" style={{ color: "var(--t-text-muted)" }}>
            {credits ? `${credits.used.toLocaleString()} / ${credits.credits.toLocaleString()} used this month` : "Loading…"}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-5 flex-1 min-h-0 overflow-y-auto pb-6">
        {/* Session count */}
        <div
          className="rounded-2xl p-6"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <h3
            className="text-[12px] font-medium uppercase tracking-wider mb-4"
            style={{ color: "var(--t-text-muted)" }}
          >
            How many sessions?
          </h3>

          {/* Number input */}
          <div className="flex items-center gap-3 mb-4">
            <input
              type="text"
              inputMode="numeric"
              value={inputVal}
              onChange={(e) => handleInputChange(e.target.value)}
              className="flex-1 px-4 py-3 rounded-xl text-[22px] font-bold text-center outline-none"
              style={{
                ...mono,
                backgroundColor: "var(--t-well-bg)",
                color: "var(--t-text)",
                border: sessions < 500 && sessions > 0 ? "1px solid #e53e3e" : "1px solid var(--t-panel-border)",
              }}
              placeholder="1,000"
            />
            <span className="text-[12px] shrink-0" style={{ color: "var(--t-text-faint)" }}>sessions</span>
          </div>

          {sessions > 0 && sessions < 500 && (
            <p className="text-[11px] mb-3" style={{ color: "#e53e3e" }}>Minimum 500 sessions</p>
          )}

          {/* Quick picks */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK.map((n) => (
              <button
                key={n}
                onClick={() => handleQuick(n)}
                className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all duration-150"
                style={{
                  backgroundColor: sessions === n ? "rgba(167,139,250,0.12)" : "var(--t-well-bg)",
                  color: sessions === n ? "var(--t-glow)" : "var(--t-text-muted)",
                  border: sessions === n ? "1px solid var(--t-glow)" : "1px solid transparent",
                }}
              >
                {n.toLocaleString()}
              </button>
            ))}
          </div>
        </div>

        {/* Price breakdown */}
        {sessions >= 500 && !isCustom && (
          <div
            className="rounded-2xl p-6"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <h3
              className="text-[12px] font-medium uppercase tracking-wider mb-4"
              style={{ color: "var(--t-text-muted)" }}
            >
              Price Breakdown
            </h3>

            <div className="space-y-2 mb-4">
              {breakdown.map((b, i) => (
                <div key={i} className="flex items-center justify-between text-[12px]">
                  <div>
                    <span style={{ color: "var(--t-text)" }}>{b.sessions.toLocaleString()} sessions</span>
                    <span className="ml-2" style={{ color: "var(--t-text-faint)" }}>× TZS {b.rate}</span>
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-glow)" }}>
                      {b.tier}
                    </span>
                  </div>
                  <span style={{ color: "var(--t-text-muted)" }}>TZS {b.subtotal.toLocaleString()}</span>
                </div>
              ))}
            </div>

            <div
              className="flex items-center justify-between rounded-xl px-4 py-3"
              style={{ backgroundColor: "var(--t-well-bg)" }}
            >
              <span className="text-[13px] font-medium" style={{ color: "var(--t-text)" }}>Total</span>
              <span className="text-[22px] font-bold" style={{ ...mono, color: "var(--t-glow)" }}>
                TZS {total.toLocaleString()}
              </span>
            </div>
          </div>
        )}

        {/* 100K+ custom */}
        {isCustom && (
          <div
            className="rounded-2xl p-6 text-center"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <Mail className="w-8 h-8 mx-auto mb-3" style={{ color: "var(--t-glow)" }} />
            <h3 className="text-[15px] font-semibold mb-2" style={{ color: "var(--t-text)" }}>
              Enterprise Volume
            </h3>
            <p className="text-[12px] mb-4" style={{ color: "var(--t-text-muted)" }}>
              100K+ sessions? We&apos;ll set up custom pricing for you.
            </p>
            <a
              href="mailto:hello@galacha.me?subject=Enterprise%20Pricing&body=I%20need%20about%20100K%2B%20sessions%20per%20month"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-medium no-underline"
              style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
            >
              <Mail className="w-3.5 h-3.5" />
              Contact Us
            </a>
          </div>
        )}

        {/* Payment — only if valid amount */}
        {sessions >= 500 && !isCustom && (
          <div
            className="rounded-2xl p-6"
            style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
          >
            <h3
              className="text-[12px] font-medium uppercase tracking-wider mb-4"
              style={{ color: "var(--t-text-muted)" }}
            >
              Pay via Mobile Money
            </h3>

            {/* Phone input */}
            <div className="mb-4">
              <label className="text-[11px] font-medium uppercase tracking-wider mb-1.5 block" style={{ color: "var(--t-text-faint)" }}>
                Phone Number
              </label>
              <div className="flex gap-2">
                <span
                  className="flex items-center px-3 rounded-lg text-[13px]"
                  style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}
                >
                  +255
                </span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="7XXXXXXXX"
                  className="flex-1 px-3 py-2.5 rounded-lg text-[13px] outline-none"
                  style={{
                    backgroundColor: "var(--t-well-bg)",
                    color: "var(--t-text)",
                    border: "1px solid var(--t-panel-border)",
                  }}
                />
              </div>
              <p className="text-[10px] mt-1.5" style={{ color: "var(--t-text-faint)" }}>
                Airtel Money · M-Pesa · Mixx by Yas · Halotel
              </p>
            </div>

            {error && (
              <p className="text-[12px] mb-3" style={{ color: "#e53e3e" }}>{error}</p>
            )}

            <button
              onClick={handlePurchase}
              disabled={purchasing}
              className="w-full py-3 rounded-xl text-[13px] font-semibold tracking-wide flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-50"
              style={{
                background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                color: "#fff",
              }}
            >
              {purchasing ? (
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Zap className="w-4 h-4" />
              )}
              {purchasing ? "Processing…" : `Pay TZS ${total.toLocaleString()}`}
            </button>
          </div>
        )}

        {/* Tier reference */}
        <div
          className="rounded-2xl p-5"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { range: "0 – 2K", rate: "Free", label: "Free" },
              { range: "2K – 10K", rate: "TZS 4", label: "Starter" },
              { range: "10K – 50K", rate: "TZS 3", label: "Growth" },
              { range: "50K – 100K", rate: "TZS 2", label: "Scale" },
            ].map((t) => (
              <div key={t.label} className="rounded-lg py-2" style={{ backgroundColor: "var(--t-well-bg)" }}>
                <p className="text-[13px] font-semibold" style={{ color: "var(--t-text)" }}>{t.rate}</p>
                <p className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>{t.range}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
