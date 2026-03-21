"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

const T = {
  bg: "#0a0a0f",
  s1: "#111118",
  s2: "#1a1a24",
  s3: "#25252f",
  glow: "#a78bfa",
  deep: "#7c3aed",
  text: "#e5e7eb",
  muted: "#6b7280",
  faint: "#4b5563",
  border: "rgba(255,255,255,0.06)",
} as const;

/* ── Liquid blobs ── */
function Blobs() {
  return (
    <div className="fixed inset-0 pointer-events-none z-[1] overflow-hidden">
      <div style={{ position: "absolute", top: "-12%", right: "-8%", width: "40vw", height: "40vw", background: `radial-gradient(circle,${T.deep}1a 0%,${T.glow}08 40%,transparent 70%)`, filter: "blur(80px)", animation: "b1 8s ease-in-out infinite alternate" }} />
      <div style={{ position: "absolute", bottom: "-8%", left: "-6%", width: "30vw", height: "30vw", background: `radial-gradient(circle,${T.glow}12 0%,${T.deep}06 50%,transparent 75%)`, filter: "blur(70px)", animation: "b2 10s ease-in-out infinite alternate" }} />
      <div style={{ position: "absolute", top: "35%", left: "50%", width: "18vw", height: "18vw", background: `radial-gradient(circle,#6366f115 0%,transparent 60%)`, filter: "blur(50px)", animation: "b3 6s ease-in-out infinite alternate" }} />
    </div>
  );
}

/* ── Particles ── */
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
    for (let i = 0; i < 8; i++) spawn();
    const iv = setInterval(spawn, 1100);
    return () => { on = false; clearInterval(iv); };
  }, []);
  return <div ref={ref} className="fixed inset-0 pointer-events-none z-[2] overflow-hidden" />;
}

/* ── Divider ── */
function Kiri({ kanji }: { kanji: string }) {
  return (
    <div className="flex items-center justify-center py-10 relative">
      <div style={{ width: "min(300px,55vw)", height: 1, background: `linear-gradient(90deg,transparent,${T.deep}35,${T.glow}25,${T.deep}35,transparent)` }} />
      <span className="absolute px-4" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 200, fontSize: ".95rem", color: `${T.deep}50`, background: T.bg, letterSpacing: ".3em" }}>{kanji}</span>
    </div>
  );
}

/* ── Feature ── */
function Feat({ jp, title, sub }: { jp: string; title: string; sub: string }) {
  return (
    <div
      className="relative p-5 rounded-xl overflow-hidden transition-all duration-400"
      style={{ background: `${T.s1}80`, backdropFilter: "blur(20px)", border: `1px solid ${T.glow}06` }}
      onMouseEnter={(e) => { e.currentTarget.style.background = `${T.glow}0a`; e.currentTarget.style.borderColor = `${T.glow}15`; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = `${T.s1}80`; e.currentTarget.style.borderColor = `${T.glow}06`; }}
    >
      <span className="absolute top-2 right-3" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "2.2rem", color: `${T.glow}08` }}>{jp}</span>
      <h3 className="text-[.92rem] font-bold mb-1 relative z-[1]" style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}>
        <span className="inline-block w-2.5 h-px mr-2 align-middle rounded-full" style={{ background: T.glow }} />
        {title}
      </h3>
      <p className="text-[.78rem] leading-relaxed relative z-[1]" style={{ color: T.muted }}>{sub}</p>
    </div>
  );
}

export default function LandingPage() {
  useEffect(() => {
    const els = document.querySelectorAll("[data-r]");
    const obs = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) e.target.classList.add("vis"); }),
      { threshold: 0.08, rootMargin: "0px 0px -20px 0px" },
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@200;400;700;900&family=IBM+Plex+Mono:wght@400;500&display=swap');
        @keyframes pf{0%{opacity:0;transform:translateY(0) translateX(0) scale(1)}10%{opacity:.7}70%{opacity:.3}100%{opacity:0;transform:translateY(-100vh) translateX(var(--d)) scale(.1)}}
        @keyframes b1{0%{transform:translate(0,0) scale(1)}100%{transform:translate(-3vw,4vh) scale(1.12)}}
        @keyframes b2{0%{transform:translate(0,0) scale(1)}100%{transform:translate(4vw,-3vh) scale(1.08)}}
        @keyframes b3{0%{transform:translate(0,0) scale(1)}100%{transform:translate(-2vw,2vh) scale(1.15)}}
        @keyframes fu{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)}}
        [data-r]{opacity:0;transform:translateY(20px);transition:all .6s cubic-bezier(.25,.46,.45,.94)}
        [data-r].vis{opacity:1;transform:translateY(0)}
        ::selection{background:${T.glow}30;color:#fff}
        ::-webkit-scrollbar{display:none}
        html{scroll-behavior:smooth;scrollbar-width:none;-ms-overflow-style:none}
      `}</style>

      {/* Noise */}
      <div className="fixed inset-0 pointer-events-none z-[9998]" style={{ opacity: .35, mixBlendMode: "overlay", backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 512 512' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E")`, backgroundSize: "128px" }} />

      <Blobs />
      <Particles />

      <div style={{ background: T.bg, fontFamily: "system-ui,sans-serif", color: T.muted, lineHeight: 1.7 }}>

        {/* ── NAV ── */}
        <nav className="fixed top-0 left-0 right-0 z-[1000] flex items-center justify-between px-6 md:px-10 py-3.5" style={{ background: `${T.bg}e8`, backdropFilter: "blur(16px)", borderBottom: `1px solid ${T.glow}04` }}>
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: `linear-gradient(135deg,${T.deep},${T.glow})` }}>
              <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: ".85rem", color: "#fff", lineHeight: 1 }}>ガ</span>
            </div>
            <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: ".95rem", color: T.text, letterSpacing: ".06em" }}>Galacha</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/login" className="text-[.72rem] font-medium tracking-[.1em] uppercase transition-colors duration-200" style={{ color: T.muted }} onMouseEnter={(e) => { e.currentTarget.style.color = T.glow; }} onMouseLeave={(e) => { e.currentTarget.style.color = T.muted; }}>
              Sign In
            </Link>
            <Link href="/register" className="px-4 py-1.5 rounded-lg text-[.72rem] font-semibold tracking-[.08em] uppercase transition-all duration-200" style={{ background: `linear-gradient(135deg,${T.deep},${T.glow})`, color: "#fff" }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.boxShadow = `0 4px 20px ${T.deep}50`; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "none"; }}>
              Start Free
            </Link>
          </div>
        </nav>

        {/* ── HERO ── */}
        <section className="relative min-h-screen flex flex-col items-center justify-center text-center px-6 pt-24 pb-12 overflow-hidden">
          {/* Watermark */}
          <div className="absolute pointer-events-none select-none" style={{ top: "50%", left: "50%", transform: "translate(-50%,-50%)", fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "clamp(14rem,32vw,24rem)", color: `${T.glow}03`, lineHeight: 1 }}>ガ</div>

          <p className="relative z-[2] mb-5" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 200, fontSize: ".75rem", letterSpacing: ".5em", color: T.glow, animation: "fu .6s ease both" }}>
            セッション再生
          </p>

          <h1 className="relative z-[2] mb-2" style={{ fontFamily: "'Noto Serif JP',serif", fontSize: "clamp(3rem,9vw,7rem)", fontWeight: 900, lineHeight: .92, animation: "fu .6s .08s ease both" }}>
            <span style={{ background: `linear-gradient(180deg,#fff 0%,${T.glow} 55%,${T.deep} 100%)`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", filter: `drop-shadow(0 0 35px ${T.glow}30)` }}>
              Galacha
            </span>
          </h1>

          <p className="relative z-[2] mb-8" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 700, fontSize: ".8rem", color: T.faint, letterSpacing: ".28em", animation: "fu .6s .14s ease both" }}>SESSION REPLAY</p>

          <p className="relative z-[2] max-w-sm mb-8 text-[.9rem]" style={{ color: T.muted, animation: "fu .6s .2s ease both" }}>
            Two lines of code. Every session recorded.
          </p>

          <div className="relative z-[2] flex gap-3 justify-center" style={{ animation: "fu .6s .26s ease both" }}>
            <Link href="/register" className="px-7 py-2.5 rounded-xl text-[.82rem] font-semibold tracking-[.06em] no-underline transition-all duration-300" style={{ background: `linear-gradient(135deg,${T.deep},${T.glow})`, color: "#fff", boxShadow: `0 4px 30px ${T.deep}45` }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = `0 8px 40px ${T.deep}60`; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = `0 4px 30px ${T.deep}45`; }}>
              始める
            </Link>
            <Link href="/login" className="px-7 py-2.5 rounded-xl text-[.82rem] font-medium tracking-[.06em] no-underline transition-all duration-300" style={{ color: T.glow, border: `1px solid ${T.glow}25`, backdropFilter: "blur(12px)" }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = T.glow; e.currentTarget.style.background = `${T.glow}08`; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = `${T.glow}25`; e.currentTarget.style.background = "transparent"; }}>
              ログイン
            </Link>
          </div>

          <div className="relative z-[2] flex gap-12 mt-16" style={{ animation: "fu .6s .34s ease both" }}>
            {[["2,000", "無料"], ["<50ms", "遅延"], ["∞", "保持"]].map(([n, l]) => (
              <div key={l} className="text-center">
                <span className="block text-[1.8rem] font-bold" style={{ fontFamily: "'Noto Serif JP',serif", color: T.glow, textShadow: `0 0 18px ${T.glow}20` }}>{n}</span>
                <span className="text-[.58rem] tracking-[.2em] uppercase" style={{ color: T.faint }}>{l}</span>
              </div>
            ))}
          </div>
        </section>

        <Kiri kanji="機能" />

        {/* ── FEATURES ── */}
        <section className="px-6 md:px-10 pb-14 max-w-[900px] mx-auto">
          <div className="text-center mb-10" data-r>
            <h2 style={{ fontFamily: "'Noto Serif JP',serif", fontSize: "clamp(1.5rem,3.5vw,2.3rem)", fontWeight: 900, color: T.text }}>
              全<span style={{ color: T.glow }}>機能</span>
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3" data-r>
            <Feat jp="録" title="Recording" sub="Every DOM mutation, click, scroll. 15KB SDK, zero latency." />
            <Feat jp="再" title="Replay" sub="Pixel-perfect reconstruction. Full CSS, responsive viewport." />
            <Feat jp="誤" title="Errors" sub="JS errors + failed requests pinned on timeline. Click to jump." />
            <Feat jp="網" title="Network" sub="Every fetch/XHR with status, duration, method. Color-coded." />
            <Feat jp="飛" title="Smart Skip" sub="Idle periods auto-skip at 16x. Visual indicator on screen." />
            <Feat jp="守" title="Privacy" sub="Inputs masked. No cookies. No third-party. Self-hosted option." />
          </div>
        </section>

        <Kiri kanji="始" />

        {/* ── CODE ── */}
        <section className="px-6 md:px-10 pb-14 max-w-[600px] mx-auto">
          <div className="text-center mb-10" data-r>
            <h2 style={{ fontFamily: "'Noto Serif JP',serif", fontSize: "clamp(1.5rem,3.5vw,2.3rem)", fontWeight: 900, color: T.text }}>
              二<span style={{ color: T.glow }}>行</span>
            </h2>
          </div>
          <div data-r className="rounded-2xl overflow-hidden" style={{ background: `${T.s1}90`, backdropFilter: "blur(24px)", border: `1px solid ${T.glow}08` }}>
            <div className="flex items-center gap-2 px-4 py-2.5 rounded-t-2xl" style={{ background: `${T.glow}05`, borderBottom: `1px solid ${T.glow}06` }}>
              <span className="w-2 h-2 rounded-full" style={{ background: "#e53e3e" }} />
              <span className="w-2 h-2 rounded-full" style={{ background: "#d69e2e" }} />
              <span className="w-2 h-2 rounded-full" style={{ background: T.muted }} />
              <span className="ml-auto text-[.55rem] tracking-[.15em] uppercase" style={{ fontFamily: "'IBM Plex Mono',monospace", color: T.faint }}>index.html</span>
            </div>
            <div className="p-5 overflow-x-auto">
              <pre className="text-[.75rem] leading-[2]" style={{ fontFamily: "'IBM Plex Mono',monospace", color: T.muted }}>
                <code>
                  <span style={{ color: T.glow }}>&lt;script</span> <span style={{ color: "#c4b5fd" }}>src</span>=<span style={{ color: T.text }}>&quot;https://sdk.galacha.me/galacha.umd.js&quot;</span><span style={{ color: T.glow }}>&gt;&lt;/script&gt;</span>{"\n"}
                  <span style={{ color: T.glow }}>&lt;script&gt;</span>{"\n"}
                  {"  "}<span style={{ color: T.text }}>Galacha</span>.<span style={{ color: T.glow }}>init</span>({"{"} <span style={{ color: "#c4b5fd" }}>projectKey</span>: <span style={{ color: T.text }}>&apos;YOUR_KEY&apos;</span> {"}"});{"\n"}
                  <span style={{ color: T.glow }}>&lt;/script&gt;</span>
                </code>
              </pre>
            </div>
          </div>
        </section>

        <Kiri kanji="料" />

        {/* ── PRICING ── */}
        <section className="px-6 md:px-10 pb-14 max-w-[900px] mx-auto">
          <div className="text-center mb-10" data-r>
            <h2 style={{ fontFamily: "'Noto Serif JP',serif", fontSize: "clamp(1.5rem,3.5vw,2.3rem)", fontWeight: 900, color: T.text }}>
              料<span style={{ color: T.glow }}>金</span>
            </h2>
            <p className="text-[.82rem] mt-3" style={{ color: T.muted }}>Pay only for what you use. Start free.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" data-r>
            {/* Free */}
            <div
              className="relative rounded-xl p-5 overflow-hidden transition-all duration-400"
              style={{ background: `${T.s1}80`, backdropFilter: "blur(20px)", border: `1px solid ${T.glow}15` }}
            >
              <span className="absolute top-2 right-3" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "2.2rem", color: `${T.glow}08` }}>無</span>
              <p className="text-[.65rem] tracking-[.2em] uppercase mb-1" style={{ color: T.glow }}>Free</p>
              <p className="text-[1.6rem] font-bold mb-1" style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}>
                TZS 0
              </p>
              <p className="text-[.72rem] leading-relaxed" style={{ color: T.muted }}>
                2,000 sessions/mo
              </p>
              <p className="text-[.65rem] mt-2" style={{ color: T.faint }}>No credit card needed</p>
            </div>

            {/* Starter */}
            <div
              className="relative rounded-xl p-5 overflow-hidden transition-all duration-400"
              style={{ background: `${T.s1}80`, backdropFilter: "blur(20px)", border: `1px solid ${T.glow}06` }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = `${T.glow}15`; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = `${T.glow}06`; }}
            >
              <span className="absolute top-2 right-3" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "2.2rem", color: `${T.glow}08` }}>初</span>
              <p className="text-[.65rem] tracking-[.2em] uppercase mb-1" style={{ color: T.glow }}>Starter</p>
              <p className="text-[1.6rem] font-bold mb-1" style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}>
                TZS 4<span className="text-[.7rem] font-normal" style={{ color: T.muted }}>/session</span>
              </p>
              <p className="text-[.72rem] leading-relaxed" style={{ color: T.muted }}>
                2,001 – 10,000
              </p>
              <p className="text-[.65rem] mt-2" style={{ color: T.faint }}>Up to 10K sessions/mo</p>
            </div>

            {/* Growth */}
            <div
              className="relative rounded-xl p-5 overflow-hidden transition-all duration-400"
              style={{ background: `${T.s1}80`, backdropFilter: "blur(20px)", border: `1px solid ${T.glow}06` }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = `${T.glow}15`; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = `${T.glow}06`; }}
            >
              <span className="absolute top-2 right-3" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "2.2rem", color: `${T.glow}08` }}>成</span>
              <p className="text-[.65rem] tracking-[.2em] uppercase mb-1" style={{ color: T.glow }}>Growth</p>
              <p className="text-[1.6rem] font-bold mb-1" style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}>
                TZS 3<span className="text-[.7rem] font-normal" style={{ color: T.muted }}>/session</span>
              </p>
              <p className="text-[.72rem] leading-relaxed" style={{ color: T.muted }}>
                10,001 – 50,000
              </p>
              <p className="text-[.65rem] mt-2" style={{ color: T.faint }}>Up to 50K sessions/mo</p>
            </div>

            {/* Scale */}
            <div
              className="relative rounded-xl p-5 overflow-hidden transition-all duration-400"
              style={{ background: `${T.s1}80`, backdropFilter: "blur(20px)", border: `1px solid ${T.glow}06` }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = `${T.glow}15`; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = `${T.glow}06`; }}
            >
              <span className="absolute top-2 right-3" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "2.2rem", color: `${T.glow}08` }}>拡</span>
              <p className="text-[.65rem] tracking-[.2em] uppercase mb-1" style={{ color: T.glow }}>Scale</p>
              <p className="text-[1.6rem] font-bold mb-1" style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}>
                TZS 2<span className="text-[.7rem] font-normal" style={{ color: T.muted }}>/session</span>
              </p>
              <p className="text-[.72rem] leading-relaxed" style={{ color: T.muted }}>
                50,001+
              </p>
              <p className="text-[.65rem] mt-2" style={{ color: T.faint }}>Unlimited sessions</p>
            </div>
          </div>
        </section>

        {/* ── CTA ── */}
        <section className="py-24 px-6 text-center relative overflow-hidden">
          <div className="absolute" style={{ top: "45%", left: "50%", width: "40vw", height: "28vw", transform: "translate(-50%,-50%)", background: `radial-gradient(ellipse,${T.glow}0a 0%,${T.deep}05 40%,transparent 70%)`, filter: "blur(60px)", animation: "b1 5s ease-in-out infinite alternate" }} />
          <div className="absolute pointer-events-none select-none" style={{ top: "50%", left: "50%", transform: "translate(-50%,-50%)", fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "clamp(10rem,25vw,18rem)", color: `${T.glow}03`, lineHeight: 1 }}>見</div>

          <h2 data-r className="relative z-[2]" style={{ fontFamily: "'Noto Serif JP',serif", fontSize: "clamp(1.8rem,5vw,3.2rem)", fontWeight: 900, color: T.text }}>
            見<span style={{ color: T.glow }}>る</span>
          </h2>
          <p data-r className="relative z-[2] text-[.82rem] mt-3 mb-8" style={{ color: T.faint }}>2,000 sessions/month free. Pay as you grow.</p>
          <Link href="/register" data-r className="relative z-[2] inline-block px-9 py-3 rounded-xl text-[.82rem] font-semibold tracking-[.06em] no-underline transition-all duration-300" style={{ background: `linear-gradient(135deg,${T.deep},${T.glow})`, color: "#fff", boxShadow: `0 4px 30px ${T.deep}45` }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; }}>
            始める — Start Free
          </Link>
        </section>

        {/* ── FOOTER ── */}
        <footer className="py-6 px-6 text-center" style={{ borderTop: `1px solid ${T.glow}06` }}>
          <div className="inline-flex items-center justify-center w-8 h-8 rounded-lg mb-2.5" style={{ background: `linear-gradient(135deg,${T.deep}40,${T.glow}30)`, border: `1px solid ${T.glow}15` }}>
            <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, color: T.glow, fontSize: ".9rem" }}>ガ</span>
          </div>
          <p className="text-[.65rem] tracking-[.05em]" style={{ color: T.faint }}>Galacha Logs — Tanzania</p>
        </footer>
      </div>
    </>
  );
}
