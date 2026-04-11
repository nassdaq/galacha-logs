"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { Lightning, Check, EnvelopeSimple } from "@phosphor-icons/react";

const mono = { fontFamily: "Montserrat, system-ui, sans-serif" };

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

interface Props {
  /** Compact mode: single-card tight layout (e.g. settings sidebar col) */
  compact?: boolean;
}

export default function BuySessionsCard({ compact = false }: Props) {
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
      const resp = await api.purchaseSessions({
        sessions,
        phone: formatted,
        payment_type: payMethod,
        email: payMethod === "card" ? email : undefined,
        name: payMethod === "card" ? name : undefined,
      });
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

  if (result) {
    return (
      <div className="flex flex-col items-center text-center py-4">
        <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3" style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }}>
          <Check weight="duotone" size={24} className="text-white" />
        </div>
        <h3 className="text-[15px] font-semibold mb-1" style={{ ...mono, color: "var(--t-text)" }}>Payment Initiated</h3>
        <p className="text-[11px] mb-1" style={{ color: "var(--t-text-muted)" }}>Check your phone for the USSD prompt.</p>
        <p className="text-[11px] mb-1" style={{ color: "var(--t-text)" }}>{result.sessions.toLocaleString()} sessions · TZS {result.amount.toLocaleString()}</p>
        <p className="text-[10px] mb-3" style={{ color: "var(--t-text-faint)" }}>Ref: {result.reference.slice(0, 12)}…</p>
        {result.payment_url && (
          <a href={result.payment_url} target="_blank" rel="noopener noreferrer" className="inline-block px-4 py-2 rounded-lg text-[11px] font-medium no-underline mb-2" style={{ background: "var(--t-glow)", color: "#fff" }}>
            Complete on Web
          </a>
        )}
        <button
          onClick={() => setResult(null)}
          className="text-[11px] px-4 py-1.5 rounded-lg"
          style={{ color: "var(--t-text-muted)", border: "1px solid var(--t-separator)" }}
        >
          Buy More
        </button>
      </div>
    );
  }

  const pad = compact ? "" : "";

  return (
    <div className={pad}>
      {/* Sessions input */}
      <div className="mb-3">
        <p className="text-[10px] uppercase tracking-wider mb-2" style={{ color: "var(--t-text-faint)" }}>Sessions</p>
        <div className="flex items-center gap-2 mb-2">
          <input
            type="text"
            inputMode="numeric"
            value={inputVal}
            onChange={(e) => handleInputChange(e.target.value)}
            className="flex-1 px-3 py-2 rounded-xl text-[16px] font-bold text-center outline-none"
            style={{
              ...mono,
              backgroundColor: "var(--t-well-bg)",
              color: "var(--t-text)",
              border: sessions > 0 && sessions < 250 ? "1px solid #e53e3e" : "1px solid var(--t-panel-border)",
            }}
            placeholder="5,000"
          />
        </div>
        {sessions > 0 && sessions < 250 && (
          <p className="text-[10px] mb-1" style={{ color: "#e53e3e" }}>Minimum 250 sessions</p>
        )}
        <div className="grid grid-cols-4 gap-1">
          {QUICK.map((n) => (
            <button
              key={n}
              onClick={() => handleQuick(n)}
              className="py-1 rounded-lg text-[10px] font-medium transition-all"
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

      {/* Price */}
      {sessions >= 250 && !isCustom && (
        <div className="rounded-xl p-3 mb-3" style={{ backgroundColor: "var(--t-well-bg)" }}>
          <div className="flex items-center justify-between mb-2">
            <p className="text-[10px]" style={{ color: "var(--t-text-faint)" }}>TZS {rate.toFixed(2)}/session</p>
            <p className="text-[18px] font-bold" style={{ ...mono, color: "var(--t-glow)" }}>
              TZS {total.toLocaleString()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[9px] shrink-0" style={{ color: "var(--t-text-faint)" }}>4</span>
            <div className="flex-1 h-1 rounded-full relative" style={{ backgroundColor: "rgba(167,139,250,0.1)" }}>
              <div
                className="absolute top-0 left-0 h-full rounded-full"
                style={{
                  width: `${Math.max(5, ((4 - rate) / 2.5) * 100)}%`,
                  background: "linear-gradient(90deg, var(--t-gradient-from), var(--t-gradient-to))",
                }}
              />
            </div>
            <span className="text-[9px] shrink-0" style={{ color: "var(--t-text-faint)" }}>1.5</span>
          </div>
        </div>
      )}

      {/* Custom */}
      {isCustom && (
        <div className="rounded-xl p-4 text-center mb-3" style={{ backgroundColor: "var(--t-well-bg)" }}>
          <EnvelopeSimple weight="duotone" size={24} className="mx-auto mb-2" style={{ color: "var(--t-glow)" }} />
          <p className="text-[11px] mb-2" style={{ color: "var(--t-text-muted)" }}>Need 100K+ ? Custom pricing.</p>
          <a
            href="mailto:hello@galacha.me?subject=Bulk%20Sessions"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[10px] font-medium no-underline"
            style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
          >
            <EnvelopeSimple weight="duotone" size={12} /> Contact
          </a>
        </div>
      )}

      {/* Payment */}
      {sessions >= 250 && !isCustom && (
        <>
          <div className="flex gap-1 mb-3 p-1 rounded-lg" style={{ backgroundColor: "var(--t-well-bg)" }}>
            {(["mobile", "card"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setPayMethod(m)}
                className="flex-1 py-1.5 rounded-md text-[10px] font-medium uppercase tracking-wider transition-all"
                style={{
                  backgroundColor: payMethod === m ? "rgba(167,139,250,0.12)" : "transparent",
                  color: payMethod === m ? "var(--t-glow)" : "var(--t-text-faint)",
                  border: payMethod === m ? "1px solid var(--t-glow)" : "1px solid transparent",
                }}
              >
                {m === "mobile" ? "Mobile" : "Card"}
              </button>
            ))}
          </div>

          {payMethod === "card" && (
            <div className="grid grid-cols-2 gap-2 mb-2">
              <input
                type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name"
                className="px-2.5 py-2 rounded-lg text-[11px] outline-none"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
              />
              <input
                type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email"
                className="px-2.5 py-2 rounded-lg text-[11px] outline-none"
                style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
              />
            </div>
          )}

          <div className="flex gap-2 mb-2">
            <span className="flex items-center px-2.5 rounded-lg text-[11px]" style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}>+255</span>
            <input
              type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="7XXXXXXXX"
              className="flex-1 px-2.5 py-2 rounded-lg text-[11px] outline-none"
              style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text)", border: "1px solid var(--t-panel-border)" }}
            />
          </div>

          <p className="text-[9px] mb-2" style={{ color: "var(--t-text-faint)" }}>
            {payMethod === "mobile" ? "Airtel · M-Pesa · Mixx · Halotel" : "Visa · Mastercard"}
          </p>

          {error && <p className="text-[10px] mb-2" style={{ color: "#e53e3e" }}>{error}</p>}

          <button
            onClick={handlePurchase} disabled={purchasing}
            className="w-full py-2.5 rounded-xl text-[12px] font-semibold tracking-wide flex items-center justify-center gap-1.5 disabled:opacity-50"
            style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))", color: "#fff" }}
          >
            {purchasing ? <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Lightning weight="duotone" size={12} />}
            {purchasing ? "Processing…" : `Pay TZS ${total.toLocaleString()}`}
          </button>
        </>
      )}
    </div>
  );
}
