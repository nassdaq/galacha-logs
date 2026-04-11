/**
 * HeroDevice - centered phone mockup with a live-looking session replay
 * frame + two floating glass cards. Everything is CSS/SVG, no images.
 *
 * Inspired by the NebulaPay hero layout, translated into Galacha's
 * visual language: purple accent, mono labels, touch trail overlay that
 * mimics the real replay feature.
 */
export default function HeroDevice() {
  return (
    <div className="relative w-full max-w-[820px] mx-auto mt-10 md:mt-14 h-[420px] md:h-[500px]">
      {/* Purple/indigo glow behind the phone */}
      <div
        className="absolute inset-x-0 top-12 mx-auto w-[70%] h-[70%] rounded-full blur-3xl opacity-60 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse at 50% 50%, rgba(137,82,241,0.55), rgba(67,40,145,0.3) 40%, transparent 70%)",
        }}
      />

      {/* Phone */}
      <div className="absolute left-1/2 -translate-x-1/2 top-10 md:top-14 w-[230px] md:w-[280px] aspect-[9/19.5]">
        <PhoneFrame />
      </div>

      {/* LEFT floating card — Gesture detail */}
      <GestureCard className="absolute left-0 md:left-6 top-[220px] md:top-[260px] w-[240px] md:w-[260px] hidden sm:block" />

      {/* RIGHT floating card — Session summary */}
      <SessionCard className="absolute right-0 md:right-6 top-[90px] md:top-[120px] w-[240px] md:w-[270px] hidden sm:block" />
    </div>
  );
}

// ── Phone mockup with touch trail overlay ────────────────────────────────

function PhoneFrame() {
  return (
    <div
      className="relative w-full h-full rounded-[38px] overflow-hidden"
      style={{
        background: "linear-gradient(180deg, #15151a 0%, #0b0b0f 100%)",
        border: "1.5px solid rgba(255,255,255,0.08)",
        boxShadow:
          "0 40px 80px -20px rgba(0,0,0,0.6), 0 0 60px rgba(137,82,241,0.18)",
      }}
    >
      {/* Screen */}
      <div className="absolute inset-[3px] rounded-[34px] overflow-hidden bg-[#0a0a0e]">
        {/* Status bar */}
        <div className="flex items-center justify-between px-5 pt-3 pb-1.5 text-[9px] font-mono text-white/70">
          <span>9:41</span>
          <span className="flex items-center gap-[3px]">
            <span className="w-[10px] h-[6px] rounded-[1px] border border-white/50" />
            <span className="opacity-80">WIFI</span>
          </span>
        </div>

        {/* Dynamic island */}
        <div className="absolute top-2 left-1/2 -translate-x-1/2 w-[88px] h-[22px] rounded-full bg-black" />

        {/* App header */}
        <div className="mt-5 px-5">
          <div className="flex items-center gap-2 mb-4">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[14px] font-semibold"
              style={{
                background: "linear-gradient(135deg, rgba(137,82,241,0.3), rgba(137,82,241,0.1))",
                color: "#c9b3ff",
                fontFamily:
                  "'Hiragino Kaku Gothic ProN', 'Noto Sans JP', system-ui, sans-serif",
              }}
            >
              ガ
            </div>
            <span className="text-[11px] text-white/85 font-semibold">Demo app</span>
            <span className="ml-auto w-5 h-5 rounded-full bg-white/5 border border-white/10" />
          </div>

          <p className="text-[8px] font-mono uppercase tracking-[0.14em] text-white/35 mb-2">
            recent activity
          </p>

          {/* List items */}
          <div className="space-y-1.5">
            {[
              { title: "Order #2391", meta: "TZS 18,400", active: true },
              { title: "Order #2390", meta: "TZS 6,200", active: false },
              { title: "Order #2389", meta: "TZS 42,800", active: false },
              { title: "Order #2388", meta: "TZS 9,100", active: false },
              { title: "Order #2387", meta: "TZS 15,500", active: false },
            ].map((row, i) => (
              <div
                key={i}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-md"
                style={{
                  background: row.active
                    ? "rgba(137,82,241,0.18)"
                    : "rgba(255,255,255,0.025)",
                  border: row.active
                    ? "1px solid rgba(137,82,241,0.4)"
                    : "1px solid rgba(255,255,255,0.04)",
                }}
              >
                <span className="text-[8px] text-white/80">{row.title}</span>
                <span className="text-[7.5px] font-mono text-white/45">{row.meta}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Touch trail overlay — the actual feature, echoed here */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>
          <defs>
            <linearGradient id="trail-grad-hero" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#8952f1" stopOpacity="0.1" />
              <stop offset="50%" stopColor="#8952f1" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#c9b3ff" stopOpacity="1" />
            </linearGradient>
          </defs>
          {/* Vertical-ish swipe trail down the list */}
          <path
            d="M 150 140 Q 155 200 148 260 T 152 360"
            fill="none"
            stroke="url(#trail-grad-hero)"
            strokeWidth="3"
            strokeLinecap="round"
            style={{ filter: "drop-shadow(0 0 8px rgba(137,82,241,0.8))" }}
          />
          {/* Arrow head (down) at release point */}
          <g transform="translate(152, 360)">
            <circle r="9" fill="rgba(137,82,241,0.28)" stroke="#8952f1" strokeWidth="1.5" />
            <path d="M -3 -4 L 0 4 L 3 -4 Z" fill="#fff" />
          </g>
        </svg>
      </div>

      {/* Side buttons */}
      <div className="absolute left-[-1.5px] top-[120px] w-[3px] h-[36px] bg-white/15 rounded-l-sm" />
      <div className="absolute left-[-1.5px] top-[170px] w-[3px] h-[56px] bg-white/15 rounded-l-sm" />
      <div className="absolute right-[-1.5px] top-[140px] w-[3px] h-[72px] bg-white/15 rounded-r-sm" />
    </div>
  );
}

// ── Floating glass cards ──────────────────────────────────────────────────

function GestureCard({ className = "" }: { className?: string }) {
  return (
    <div
      className={`${className} rounded-2xl p-4 backdrop-blur-md`}
      style={{
        background: "rgba(22, 22, 28, 0.55)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        boxShadow: "0 20px 50px -10px rgba(0,0,0,0.5)",
      }}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-white/45">
          gesture
        </span>
        <span className="text-[9px] font-mono text-brand">+30hz</span>
      </div>

      {/* Mini trail viz */}
      <svg viewBox="0 0 200 60" className="w-full h-[54px] mb-3">
        <defs>
          <linearGradient id="mini-trail" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#8952f1" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#c9b3ff" stopOpacity="1" />
          </linearGradient>
        </defs>
        <path
          d="M 10 40 Q 50 10 100 30 T 180 15"
          fill="none"
          stroke="url(#mini-trail)"
          strokeWidth="2.5"
          strokeLinecap="round"
          style={{ filter: "drop-shadow(0 0 5px rgba(137,82,241,0.7))" }}
        />
        <g transform="translate(180, 15)">
          <circle r="7" fill="rgba(137,82,241,0.3)" stroke="#8952f1" strokeWidth="1.2" />
          <path d="M -2 -3 L 3 0 L -2 3 Z" fill="#fff" />
        </g>
      </svg>

      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "type", value: "swipe →" },
          { label: "dur", value: "412ms" },
          { label: "pts", value: "12" },
        ].map((m) => (
          <div key={m.label}>
            <div className="text-[8px] font-mono uppercase tracking-wider text-white/30">
              {m.label}
            </div>
            <div className="text-[11px] font-mono text-white/90 mt-0.5">{m.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SessionCard({ className = "" }: { className?: string }) {
  return (
    <div
      className={`${className} rounded-2xl p-4 backdrop-blur-md`}
      style={{
        background: "rgba(22, 22, 28, 0.55)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        boxShadow: "0 20px 50px -10px rgba(0,0,0,0.5)",
      }}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-white/45">
          session · live
        </span>
        <span className="flex items-center gap-1 text-[9px] font-mono text-brand">
          <span className="w-1.5 h-1.5 rounded-full bg-brand animate-pulse" />
          rec
        </span>
      </div>

      <div className="text-[22px] font-semibold text-white mb-0.5 tracking-[-0.02em]">
        2m 47s
      </div>
      <div className="text-[10px] font-mono text-white/40 mb-3">
        visitor_9f3e · android
      </div>

      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/[0.06]">
        {[
          { label: "taps", value: "24" },
          { label: "errors", value: "1", accent: true },
          { label: "net", value: "12" },
        ].map((m) => (
          <div key={m.label}>
            <div className="text-[8px] font-mono uppercase tracking-wider text-white/30">
              {m.label}
            </div>
            <div
              className="text-[13px] font-semibold mt-0.5"
              style={{ color: m.accent ? "#ef4444" : "#fff" }}
            >
              {m.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
