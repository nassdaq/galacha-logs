"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import type { CreditsResponse } from "@/lib/types";
import { ArrowLeft, Zap, Check, Mail } from "lucide-react";
import Link from "next/link";

const mono = { fontFamily: "Montserrat, system-ui, sans-serif" };

// Sliding scale: more sessions = cheaper per session
// Interpolate between breakpoints
const BREAKPOINTS = [
  { sessions: 250, rate: 4.0 },
  { sessions: 1_000, rate: 3.5 },
  { sessions: 5_000, rate: 3.0 },
  { sessions: 10_000, rate: 2.5 },
  { sessions: 50_000, rate: 2.0 },
  { sessions: 100_000, rate: 1.5 },
];

function getRate(sessions: number): number {
  if (sessions <= BREAKPOINTS[0].sessions) return BREAKPOINTS[0].rate;
  if (sessions >= BREAKPOINTS[BREAKPOINTS.length - 1].sessions) return BREAKPOINTS[BREAKPOINTS.length - 1].rate;
  for (let i = 0; i < BREAKPOINTS.length - 1; i++) {
    const a = BREAKPOINTS[i], b = BREAKPOINTS[i + 1];
    if (sessions >= a.sessions && sessions <= b.sessions) {
      const t = (sessions - a.sessions) / (b.sessions - a.sessions);
      return Math.round((a.rate + t * (b.rate - a.rate)) * 100) / 100;
    }
  }
  return 1.5;
}

function calcPrice(sessions: number): number {
  return Math.round(sessions * getRate(sessions));
}

const QUICK = [5_000, 10_000, 25_000, 50_000];

export default function UpgradePage() {
  const [credits, setCredits] = useState<CreditsResponse | null>(null);
  const [sessions, setSessions] = useState(5_000);
  const [inputVal, setInputVal] = useState("5,000");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [payMethod, setPayMethod] = useState<"mobile" | "card">("mobile");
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

  const isCustom = sessions > 100_000;
  const rate = getRate(sessions);
  const total = calcPrice(sessions);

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
    if (sessions < 250) { setError("Minimum 250 sessions"); return; }
    if (sessions > 100_000) { return; }
    if (!phone || phone.length < 9) { setError("Enter a valid phone number"); return; }
    if (payMethod === "card" && !email) { setError("Email is required for card payments"); return; }
    if (payMethod === "card" && !name) { setError("Name is required for card payments"); return; }
    setError("");
    setPurchasing(true);
    try {
      const formatted = phone.startsWith("+") ? phone : phone.startsWith("0") ? "+255" + phone.slice(1) : "+255" + phone;
      const resp = await api.purchaseSessions({ sessions, phone: formatted, payment_type: payMethod, email: payMethod === "card" ? email : undefined, name: payMethod === "card" ? name : undefined });
      if (payMethod === "card" && resp.payment_url) {
        window.location.href = resp.payment_url;
        return;
      }
      setResult({ status: resp.status, reference: resp.reference, amount: resp.amount, sessions, payment_url: resp.payment_url });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setPurchasing(false);
    }
  };

  // ── Success ──
  if (result) {
    return (
      <div className="animate-fade-in flex flex-col items-center justify-center flex-1 min-h-0">
        <div className="max-w-sm w-full mx-4 text-center">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-5" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }}>
            <Check className="w-7 h-7 text-white" />
          </div>
          <h2 className="text-[18px] font-semibold mb-2" style={{ ...mono, color: "var(--t-text)" }}>Payment Initiated</h2>
          <p className="text-[13px] mb-1" style={{ color: "var(--t-text-muted)" }}>Check your phone for the USSD prompt.</p>
          <p className="text-[12px] mb-1" style={{ color: "var(--t-text)" }}>{result.sessions.toLocaleString()} sessions · TZS {result.amount.toLocaleString()}</p>
          <p className="text-[11px] mb-6" style={{ color: "var(--t-text-faint)" }}>Ref: {result.reference.slice(0, 12)}…</p>
          {result.payment_url && (
            <a href={result.payment_url} target="_blank" rel="noopener noreferrer" className="inline-block px-6 py-2.5 rounded-lg text-[12px] font-medium no-underline mb-4" style={{ background: "var(--t-glow)", color: "#fff" }}>
              Complete on Web
            </a>
          )}
          <div className="flex gap-2 justify-center">
            <Link href="/projects" className="px-5 py-2 rounded-lg text-[12px] font-medium no-underline" style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-separator)" }}>
              Back to Projects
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
        <Link href="/settings" className="w-8 h-8 rounded-lg flex items-center justify-center no-underline" style={{ backgroundColor: "var(--t-well-bg)" }}>
          <ArrowLeft className="w-4 h-4" style={{ color: "var(--t-text-muted)" }} />
        </Link>
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight" style={{ ...mono, color: "var(--t-text)" }}>Buy Sessions</h1>
          <p className="text-[12px]" style={{ color: "var(--t-text-muted)" }}>
            {credits
              ? `${credits.remaining.toLocaleString()} / ${(credits.total ?? credits.credits).toLocaleString()} sessions remaining`
              : "Loading…"}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-5 flex-1 min-h-0 overflow-y-auto pb-6">
        {/* Session count */}
        <div className="rounded-2xl p-6" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
          <h3 className="text-[12px] font-medium uppercase tracking-wider mb-4" style={{ color: "var(--t-text-muted)" }}>
            How many sessions?
          </h3>

          <div className="max-w-[280px]">
            <div className="flex items-center gap-2 mb-3">
              <input
                type="text"
                inputMode="numeric"
                value={inputVal}
                onChange={(e) => handleInputChange(e.target.value)}
                className="w-[160px] px-3 py-2.5 rounded-xl text-[20px] font-bold text-center outline-none"
                style={{ ...mono, backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: sessions > 0 && sessions < 250 ? "1px solid #e53e3e" : "1px solid var(--t-panel-border)" }}
                placeholder="5,000"
              />
              <span className="text-[12px]" style={{ color: "var(--t-text-faint)" }}>sessions</span>
            </div>

            {sessions > 0 && sessions < 250 && (
              <p className="text-[11px] mb-2" style={{ color: "#e53e3e" }}>Minimum 250 sessions</p>
            )}

            {/* Quick picks */}
            <div className="flex gap-1.5">
              {QUICK.map((n) => (
                <button
                  key={n}
                  onClick={() => handleQuick(n)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all duration-150"
                  style={{
                    backgroundColor: sessions === n ? "rgba(167,139,250,0.12)" : "var(--t-well-bg)",
                    color: sessions === n ? "var(--t-glow)" : "var(--t-text-muted)",
                    border: sessions === n ? "1px solid var(--t-glow)" : "1px solid transparent",
                  }}
                >
                  {n >= 1000 ? `${n / 1000}K` : n}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Price — live calc */}
        {sessions >= 250 && !isCustom && (
          <div className="rounded-2xl p-6" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-[13px] font-medium" style={{ color: "var(--t-text)" }}>
                  {sessions.toLocaleString()} sessions
                </p>
                <p className="text-[11px]" style={{ color: "var(--t-text-faint)" }}>
                  TZS {rate.toFixed(2)}/session
                </p>
              </div>
              <div className="text-right">
                <p className="text-[26px] font-bold" style={{ ...mono, color: "var(--t-glow)" }}>
                  TZS {total.toLocaleString()}
                </p>
              </div>
            </div>

            {/* Visual rate indicator */}
            <div className="rounded-lg px-3 py-2 flex items-center gap-3" style={{ backgroundColor: "var(--t-well-bg)" }}>
              <span className="text-[10px] shrink-0" style={{ color: "var(--t-text-faint)" }}>TZS 4</span>
              <div className="flex-1 h-1.5 rounded-full relative" style={{ backgroundColor: "rgba(167,139,250,0.1)" }}>
                <div
                  className="absolute top-0 left-0 h-full rounded-full"
                  style={{
                    width: `${Math.max(5, ((4 - rate) / 2.5) * 100)}%`,
                    background: "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))",
                  }}
                />
              </div>
              <span className="text-[10px] shrink-0" style={{ color: "var(--t-text-faint)" }}>TZS 1.5</span>
            </div>
            <p className="text-[10px] mt-2 text-center" style={{ color: "var(--t-text-faint)" }}>
              Buy more → pay less per session
            </p>
          </div>
        )}

        {/* 100K+ custom */}
        {isCustom && (
          <div className="rounded-2xl p-6 text-center" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
            <Mail className="w-8 h-8 mx-auto mb-3" style={{ color: "var(--t-glow)" }} />
            <h3 className="text-[15px] font-semibold mb-2" style={{ color: "var(--t-text)" }}>Need 100K+ sessions?</h3>
            <p className="text-[12px] mb-4" style={{ color: "var(--t-text-muted)" }}>
              Let&apos;s set up custom pricing for your volume.
            </p>
            <a
              href="mailto:hello@galacha.me?subject=Bulk%20Sessions&body=I%20need%20about%20100K%2B%20sessions%20per%20month"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-[12px] font-medium no-underline"
              style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
            >
              <Mail className="w-3.5 h-3.5" />
              Contact Us
            </a>
          </div>
        )}

        {/* Payment */}
        {sessions >= 250 && !isCustom && (
          <div className="rounded-2xl p-6" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
            {/* Method toggle */}
            <div className="flex gap-1 mb-5 p-1 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
              {(["mobile", "card"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setPayMethod(m)}
                  className="flex-1 py-2 rounded-md text-[11px] font-medium uppercase tracking-wider transition-all duration-150"
                  style={{
                    backgroundColor: payMethod === m ? "rgba(167,139,250,0.12)" : "transparent",
                    color: payMethod === m ? "var(--t-glow)" : "var(--t-text-faint)",
                    border: payMethod === m ? "1px solid var(--t-glow)" : "1px solid transparent",
                  }}
                >
                  {m === "mobile" ? "Mobile Money" : "Card"}
                </button>
              ))}
            </div>

            {/* Card: name + email */}
            {payMethod === "card" && (
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div>
                  <label className="text-[11px] font-medium uppercase tracking-wider mb-1.5 block" style={{ color: "var(--t-text-faint)" }}>Full Name</label>
                  <input
                    type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="John Doe"
                    className="w-full px-3 py-2.5 rounded-lg text-[13px] outline-none"
                    style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium uppercase tracking-wider mb-1.5 block" style={{ color: "var(--t-text-faint)" }}>Email</label>
                  <input
                    type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com"
                    className="w-full px-3 py-2.5 rounded-lg text-[13px] outline-none"
                    style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                  />
                </div>
              </div>
            )}

            {/* Phone */}
            <div className="mb-4">
              <label className="text-[11px] font-medium uppercase tracking-wider mb-1.5 block" style={{ color: "var(--t-text-faint)" }}>Phone Number</label>
              <div className="flex gap-2">
                <span className="flex items-center px-3 rounded-lg text-[13px]" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}>+255</span>
                <input
                  type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="7XXXXXXXX"
                  className="flex-1 px-3 py-2.5 rounded-lg text-[13px] outline-none"
                  style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
                />
              </div>
              <p className="text-[10px] mt-1.5" style={{ color: "var(--t-text-faint)" }}>
                {payMethod === "mobile" ? "Airtel Money · M-Pesa · Mixx by Yas · Halotel" : "Visa · Mastercard"}
              </p>
            </div>

            {error && <p className="text-[12px] mb-3" style={{ color: "#e53e3e" }}>{error}</p>}

            <button
              onClick={handlePurchase} disabled={purchasing}
              className="w-full py-3 rounded-xl text-[13px] font-semibold tracking-wide flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-50"
              style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
            >
              {purchasing ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Zap className="w-4 h-4" />}
              {purchasing ? "Processing…" : payMethod === "card" ? `Pay TZS ${total.toLocaleString()} with Card` : `Pay TZS ${total.toLocaleString()}`}
            </button>
          </div>
        )}

        {/* Reference prices */}
        <div className="rounded-2xl p-5" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
          <p className="text-[10px] font-medium uppercase tracking-wider mb-3" style={{ color: "var(--t-text-faint)" }}>Price examples</p>
          <div className="grid grid-cols-3 gap-1.5 text-center">
            {[
              { n: "10K", r: "2.50" },
              { n: "50K", r: "2.00" },
              { n: "100K", r: "1.50" },
            ].map((e) => (
              <div key={e.n} className="rounded-lg py-2 px-1" style={{ backgroundColor: "var(--t-well-bg)" }}>
                <p className="text-[12px] font-bold" style={{ color: "var(--t-text)" }}>{e.n}</p>
                <p className="text-[10px]" style={{ color: "var(--t-glow)" }}>TZS {e.r}/ea</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
