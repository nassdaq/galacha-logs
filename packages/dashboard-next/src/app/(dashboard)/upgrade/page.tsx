"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import type { CreditsResponse } from "@/lib/types";
import { ArrowLeft, Zap, Check } from "lucide-react";
import Link from "next/link";

const mono = { fontFamily: "Montserrat, system-ui, sans-serif" };

const TIERS = [
  { sessions: 1_000, label: "1,000", tier: "Starter", rate: 4, jp: "初" },
  { sessions: 5_000, label: "5,000", tier: "Starter", rate: 4, jp: "初" },
  { sessions: 10_000, label: "10,000", tier: "Growth", rate: 3, jp: "成" },
  { sessions: 50_000, label: "50,000", tier: "Scale", rate: 2, jp: "拡" },
];

function calcPrice(sessions: number): number {
  let remaining = sessions;
  let total = 0;
  const starter = Math.min(remaining, 8_000);
  total += starter * 4;
  remaining -= starter;
  if (remaining <= 0) return total;
  const growth = Math.min(remaining, 40_000);
  total += growth * 3;
  remaining -= growth;
  if (remaining <= 0) return total;
  total += remaining * 2;
  return total;
}

export default function UpgradePage() {
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [selected, setSelected] = useState(1); // index into TIERS
  const [phone, setPhone] = useState("");
  const [purchasing, setPurchasing] = useState(false);
  const [result, setResult] = useState<{
    status: string;
    reference: string;
    amount: number;
    payment_url?: string;
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getCredits().then(setCredits).catch(() => {});
  }, []);

  const tier = TIERS[selected];
  const price = calcPrice(tier.sessions);

  const handlePurchase = async () => {
    if (!phone || phone.length < 10) {
      setError("Enter a valid phone number");
      return;
    }
    setError("");
    setPurchasing(true);
    try {
      const formatted = phone.startsWith("+") ? phone : phone.startsWith("0") ? "+255" + phone.slice(1) : "+255" + phone;
      const resp = await api.purchaseSessions({
        sessions: tier.sessions,
        phone: formatted,
        payment_type: "mobile",
      });
      setResult({
        status: resp.status,
        reference: resp.reference,
        amount: resp.amount,
        payment_url: resp.payment_url,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setPurchasing(false);
    }
  };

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
            Check your phone for the USSD prompt to confirm payment.
          </p>
          <p className="text-[11px] mb-6" style={{ color: "var(--t-text-faint)" }}>
            TZS {result.amount.toLocaleString()} · Ref: {result.reference.slice(0, 8)}…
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
        {/* Tier selector */}
        <div
          className="rounded-2xl p-6"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <h3
            className="text-[12px] font-medium uppercase tracking-wider mb-4"
            style={{ color: "var(--t-text-muted)" }}
          >
            Select Package
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {TIERS.map((t, i) => {
              const p = calcPrice(t.sessions);
              const isSelected = i === selected;
              return (
                <button
                  key={i}
                  onClick={() => setSelected(i)}
                  className="relative rounded-xl p-4 text-left transition-all duration-200"
                  style={{
                    backgroundColor: isSelected ? "rgba(167,139,250,0.08)" : "var(--t-well-bg)",
                    border: isSelected ? "1px solid var(--t-glow)" : "1px solid transparent",
                  }}
                >
                  <span
                    className="absolute top-1.5 right-2 text-[20px] font-bold"
                    style={{ fontFamily: "'Noto Serif JP',serif", color: isSelected ? "rgba(167,139,250,0.15)" : "rgba(167,139,250,0.06)" }}
                  >
                    {t.jp}
                  </span>
                  <p className="text-[10px] tracking-[.15em] uppercase mb-1" style={{ color: "var(--t-glow)" }}>
                    {t.tier}
                  </p>
                  <p className="text-[18px] font-bold" style={{ ...mono, color: "var(--t-text)" }}>
                    {t.label}
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                    sessions
                  </p>
                  <p className="text-[12px] font-medium mt-2" style={{ color: isSelected ? "var(--t-glow)" : "var(--t-text-muted)" }}>
                    TZS {p.toLocaleString()}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Payment */}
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

          {/* Summary */}
          <div
            className="rounded-xl p-4 mb-4 flex items-center justify-between"
            style={{ backgroundColor: "var(--t-well-bg)" }}
          >
            <div>
              <p className="text-[14px] font-semibold" style={{ color: "var(--t-text)" }}>
                {tier.label} sessions
              </p>
              <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                TZS {tier.rate}/session · {tier.tier} tier
              </p>
            </div>
            <p className="text-[20px] font-bold" style={{ ...mono, color: "var(--t-glow)" }}>
              TZS {price.toLocaleString()}
            </p>
          </div>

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
              Airtel Money, M-Pesa, Mixx by Yas, or Halotel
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
            {purchasing ? "Processing…" : `Pay TZS ${price.toLocaleString()}`}
          </button>
        </div>

        {/* Pricing info */}
        <div
          className="rounded-2xl p-6"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <h3
            className="text-[12px] font-medium uppercase tracking-wider mb-3"
            style={{ color: "var(--t-text-muted)" }}
          >
            How Pricing Works
          </h3>
          <div className="space-y-2 text-[12px]" style={{ color: "var(--t-text-muted)" }}>
            <p>First <strong style={{ color: "var(--t-text)" }}>2,000</strong> sessions each month are free.</p>
            <p>Purchased sessions are added to your monthly limit instantly.</p>
            <p>Unused purchased sessions carry over until month reset.</p>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { range: "2K–10K", rate: "TZS 4", tier: "Starter" },
              { range: "10K–50K", rate: "TZS 3", tier: "Growth" },
              { range: "50K+", rate: "TZS 2", tier: "Scale" },
            ].map((t) => (
              <div key={t.tier} className="rounded-lg py-2 px-1" style={{ backgroundColor: "var(--t-well-bg)" }}>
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
