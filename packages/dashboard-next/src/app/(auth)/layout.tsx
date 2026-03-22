"use client";

import { useEffect, useRef } from "react";

const T = {
  bg: "#0a0a0f",
  s1: "#111118",
  glow: "#a78bfa",
  deep: "#7c3aed",
  text: "#e5e7eb",
  muted: "#6b7280",
  faint: "#4b5563",
} as const;

function Blobs() {
  return (
    <div className="fixed inset-0 pointer-events-none z-[1] overflow-hidden">
      <div style={{ position: "absolute", top: "-12%", right: "-8%", width: "40vw", height: "40vw", background: `radial-gradient(circle,${T.deep}1a 0%,${T.glow}08 40%,transparent 70%)`, filter: "blur(80px)", animation: "b1 8s ease-in-out infinite alternate" }} />
      <div style={{ position: "absolute", bottom: "-8%", left: "-6%", width: "30vw", height: "30vw", background: `radial-gradient(circle,${T.glow}12 0%,${T.deep}06 50%,transparent 75%)`, filter: "blur(70px)", animation: "b2 10s ease-in-out infinite alternate" }} />
    </div>
  );
}

function Particles() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let on = true;
    const cols = [T.glow, T.deep, "#c4b5fd", "#6366f1"];
    function spawn() {
      if (!on || !c) return;
      const el = document.createElement("div");
      const s = Math.random() * 2 + 0.5;
      const dur = Math.random() * 14 + 7;
      const col = cols[Math.floor(Math.random() * cols.length)];
      el.style.cssText = `position:absolute;border-radius:50%;opacity:0;width:${s}px;height:${s}px;left:${Math.random()*100}%;bottom:-5px;background:${col};box-shadow:0 0 ${s*3}px ${col};animation:pf ${dur}s ${Math.random()*2}s linear forwards;--d:${(Math.random()-.5)*80}px`;
      c.appendChild(el);
      setTimeout(() => el.remove(), (dur + 3) * 1000);
    }
    for (let i = 0; i < 6; i++) spawn();
    const iv = setInterval(spawn, 1400);
    return () => { on = false; clearInterval(iv); };
  }, []);
  return <div ref={ref} className="fixed inset-0 pointer-events-none z-[2] overflow-hidden" />;
}

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@200;400;700;900&display=swap');
        @keyframes pf{0%{opacity:0;transform:translateY(0) translateX(0) scale(1)}10%{opacity:.7}70%{opacity:.3}100%{opacity:0;transform:translateY(-100vh) translateX(var(--d)) scale(.1)}}
        @keyframes b1{0%{transform:translate(0,0) scale(1)}100%{transform:translate(-3vw,4vh) scale(1.12)}}
        @keyframes b2{0%{transform:translate(0,0) scale(1)}100%{transform:translate(4vw,-3vh) scale(1.08)}}
        @keyframes fu{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
        ::selection{background:${T.glow}30;color:#fff}
      `}</style>

      {/* Noise overlay */}
      <div className="fixed inset-0 pointer-events-none z-[9998]" style={{ opacity: .35, mixBlendMode: "overlay", backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 512 512' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E")`, backgroundSize: "128px" }} />

      <Blobs />
      <Particles />

      <div className="min-h-screen flex flex-col items-center justify-center px-4 relative z-[10]" style={{ background: T.bg }}>
        {/* Logo */}
        <div className="mb-10 text-center" style={{ animation: "fu .5s ease both" }}>
          <a href="/" className="inline-flex items-center gap-2.5 no-underline mb-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: `linear-gradient(135deg,${T.deep},${T.glow})` }}>
              <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "1rem", color: "#fff", lineHeight: 1 }}>ガ</span>
            </div>
            <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "1.15rem", color: T.text, letterSpacing: ".06em" }}>Galacha</span>
          </a>
          <p className="text-[.65rem] tracking-[.3em] uppercase" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 200, color: `${T.glow}80` }}>
            Session Replay
          </p>
        </div>

        {/* Card */}
        <div
          className="w-full max-w-[380px] rounded-2xl p-7 relative overflow-hidden"
          style={{
            background: `${T.s1}90`,
            backdropFilter: "blur(24px)",
            border: `1px solid ${T.glow}10`,
            boxShadow: `0 8px 40px ${T.deep}15, 0 0 80px ${T.glow}05`,
            animation: "fu .5s .1s ease both",
          }}
        >
          {/* Subtle glow at top of card */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-px" style={{ background: `linear-gradient(90deg, transparent, ${T.glow}30, transparent)` }} />
          {children}
        </div>
      </div>
    </>
  );
}
