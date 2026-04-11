"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";

const HeroCanvas = dynamic(() => import("@/components/HeroCanvas"), { ssr: false });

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
      // Spawn weighted toward the two emitter zones (20% and 80% horizontally)
      const laneBias = Math.random();
      const left =
        laneBias < 0.4
          ? 15 + Math.random() * 10 // left crescent
          : laneBias < 0.8
          ? 75 + Math.random() * 10 // right crescent
          : Math.random() * 100;    // sparse elsewhere
      el.style.cssText = `position:absolute;border-radius:50%;opacity:0;width:${s}px;height:${s}px;left:${left}%;bottom:-5px;background:${col};box-shadow:0 0 ${s*3}px ${col};animation:pf ${dur}s ${Math.random()*2}s linear forwards;--d:${(Math.random()-.5)*80}px`;
      c.appendChild(el);
      setTimeout(() => el.remove(), (dur + 3) * 1000);
    }
    for (let i = 0; i < 8; i++) spawn();
    const iv = setInterval(spawn, 1100);
    return () => { on = false; clearInterval(iv); };
  }, []);
  return (
    <>
      {/* Crescent emitter glows — anchored to the bottom, showing where
          particles come from. Two overlapping radial washes per crescent
          carve a concave moon-like shape. */}
      <div className="fixed inset-x-0 bottom-0 h-[260px] pointer-events-none z-[1] overflow-hidden">
        {/* Left crescent */}
        <div
          className="absolute"
          style={{
            left: "8%",
            bottom: "-140px",
            width: "360px",
            height: "360px",
            borderRadius: "50%",
            background: `radial-gradient(circle at 50% 50%, ${T.glow}60, ${T.glow}20 35%, transparent 65%)`,
            filter: "blur(20px)",
            animation: "crescentPulse 6s ease-in-out infinite",
          }}
        />
        <div
          className="absolute"
          style={{
            left: "8%",
            bottom: "-100px",
            width: "360px",
            height: "360px",
            borderRadius: "50%",
            background: `radial-gradient(circle at 50% 60%, ${T.bg}, transparent 58%)`,
            filter: "blur(18px)",
          }}
        />

        {/* Right crescent */}
        <div
          className="absolute"
          style={{
            right: "8%",
            bottom: "-150px",
            width: "400px",
            height: "400px",
            borderRadius: "50%",
            background: `radial-gradient(circle at 50% 50%, #6366f175, #6366f125 35%, transparent 65%)`,
            filter: "blur(24px)",
            animation: "crescentPulse 7s ease-in-out infinite 1.5s",
          }}
        />
        <div
          className="absolute"
          style={{
            right: "8%",
            bottom: "-108px",
            width: "400px",
            height: "400px",
            borderRadius: "50%",
            background: `radial-gradient(circle at 50% 60%, ${T.bg}, transparent 58%)`,
            filter: "blur(20px)",
          }}
        />

        {/* Sharp emission line at the very bottom */}
        <div
          className="absolute inset-x-0 bottom-0 h-[2px]"
          style={{
            background: `radial-gradient(ellipse 80% 100% at 20% 50%, ${T.glow}90, transparent 60%), radial-gradient(ellipse 80% 100% at 80% 50%, #6366f190, transparent 60%)`,
          }}
        />
      </div>

      {/* Particles float up from the crescents */}
      <div ref={ref} className="fixed inset-0 pointer-events-none z-[2] overflow-hidden" />
    </>
  );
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
        @keyframes crescentPulse{0%,100%{opacity:.55;transform:scale(1)}50%{opacity:.85;transform:scale(1.06)}}
        @keyframes b1{0%{transform:translate(0,0) scale(1)}100%{transform:translate(-3vw,4vh) scale(1.12)}}
        @keyframes b2{0%{transform:translate(0,0) scale(1)}100%{transform:translate(4vw,-3vh) scale(1.08)}}
        @keyframes b3{0%{transform:translate(0,0) scale(1)}100%{transform:translate(-2vw,2vh) scale(1.15)}}
        @keyframes fu{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)}}
        @keyframes marquee{0%{transform:translateX(0)}100%{transform:translateX(-20%)}}
        .animate-marquee{animation:marquee 20s linear infinite}
        .animate-marquee:hover{animation-play-state:paused}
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
        <nav className="fixed top-0 left-0 right-0 z-[1000] flex items-center justify-between px-6 md:px-10 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: `linear-gradient(135deg,${T.deep},${T.glow})` }}>
              <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: ".85rem", color: "#fff", lineHeight: 1 }}>ガ</span>
            </div>
            <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: ".95rem", color: T.text, letterSpacing: ".06em" }}>Galacha</span>
          </div>
          <Link href="/login" className="text-[.72rem] font-medium tracking-[.1em] uppercase transition-colors duration-200" style={{ color: T.muted }} onMouseEnter={(e) => { e.currentTarget.style.color = T.glow; }} onMouseLeave={(e) => { e.currentTarget.style.color = T.muted; }}>
            Sign In
          </Link>
        </nav>

        {/* ── HERO — Interactive particle field ── */}
        <section className="relative min-h-screen flex flex-col items-center justify-center text-center px-6 pt-24 pb-16 overflow-hidden">
          <HeroCanvas />

          {/* Content */}
          <div className="relative z-[2]" style={{ animation: "fu .6s ease both" }}>
            <p className="mb-5 text-[.7rem] font-medium tracking-[.4em] uppercase" style={{ color: `${T.glow}90` }}>Session Replay</p>

            <h1 className="mb-4" style={{ fontSize: "clamp(2.8rem,8vw,5.5rem)", fontWeight: 700, lineHeight: 1.05, letterSpacing: "-0.03em" }}>
              <span style={{
                background: `linear-gradient(180deg, #fff 0%, ${T.glow}cc 60%, ${T.deep}80 100%)`,
                WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
              }}>
                Know exactly why<br />users leave
              </span>
            </h1>

            <p className="max-w-lg mx-auto mb-10 text-[1rem] leading-relaxed" style={{ color: T.muted }}>
              Drop two lines of code. Watch every session back. Fix what&apos;s broken before anyone complains. Built in Africa, priced for everyone.
            </p>

            <div className="flex justify-center mb-16" style={{ animation: "fu .6s .15s ease both" }}>
              <Link href="/register" className="px-8 py-3 rounded-full text-[.85rem] font-semibold no-underline transition-all duration-300" style={{
                background: `linear-gradient(135deg, ${T.deep}, ${T.glow})`,
                color: "#fff",
                boxShadow: `0 0 30px ${T.deep}40, inset 0 1px 0 rgba(255,255,255,0.1)`,
              }}
              onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = `0 0 50px ${T.deep}60, inset 0 1px 0 rgba(255,255,255,0.15)`; }}
              onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = `0 0 30px ${T.deep}40, inset 0 1px 0 rgba(255,255,255,0.1)`; }}
              >
                Start Free
              </Link>
            </div>
          </div>

          {/* Stats bar */}
          <div className="relative z-[2] flex gap-10 sm:gap-14" style={{ animation: "fu .6s .25s ease both" }}>
            {[
              ["2,000", "Free/mo"],
              ["15KB", "SDK"],
              ["2", "Lines"],
              ["<50ms", "Latency"],
            ].map(([n, l]) => (
              <div key={l} className="text-center">
                <span className="block text-[1.6rem] font-bold tracking-tight" style={{ color: "#fff" }}>{n}</span>
                <span className="text-[.6rem] tracking-[.2em] uppercase" style={{ color: T.faint }}>{l}</span>
              </div>
            ))}
          </div>
        </section>

        {/* ── TRUSTED BY — infinite marquee ── */}
        <section className="pb-20 overflow-hidden" data-r>
          <p className="text-center text-[.6rem] tracking-[.3em] uppercase mb-6 px-6" style={{ color: T.faint }}>Trusted by companies building the future</p>
          <div className="relative" style={{ maskImage: "linear-gradient(90deg, transparent 20%, black 40%, black 60%, transparent 80%)", WebkitMaskImage: "linear-gradient(90deg, transparent 20%, black 40%, black 60%, transparent 80%)" }}>
            <div className="flex gap-5 animate-marquee" style={{ width: "max-content" }}>
              {[...Array(5)].map((_, setIdx) => (
                <div key={setIdx} className="flex gap-5 shrink-0">
                  {[
                    { name: "Briq", href: "https://briq.tz", logo: <img src="/logos/briq-Dxd2DhIH.png" alt="Briq" className="h-6" style={{ filter: "grayscale(1) brightness(2)" }} /> },
                    { name: "Snippe", href: "https://snippe.sh", logo: <><img src="/logos/snippe.webp" alt="Snippe" className="h-6" style={{ filter: "grayscale(1) brightness(1.5)" }} /><span className="text-[.75rem] font-medium" style={{ color: T.faint }}>Snippe</span></> },
                    { name: "Finjounal", href: "https://finjounal.com", logo: <span className="text-[.9rem] font-bold tracking-tight" style={{ color: T.text }}>Fin<span style={{ opacity: 0.5 }}>jounal</span></span> },
                  ].map((c) => (
                    <a
                      key={`${setIdx}-${c.name}`}
                      href={c.href}
                      target="_blank"
                      rel="noopener"
                      className="flex items-center gap-2.5 px-5 py-2.5 rounded-xl shrink-0 transition-all duration-300 no-underline"
                      style={{ border: `1px solid ${T.glow}08`, background: `${T.s1}60` }}
                      onMouseEnter={(e) => { e.currentTarget.style.borderColor = `${T.glow}20`; e.currentTarget.style.background = `${T.glow}06`; }}
                      onMouseLeave={(e) => { e.currentTarget.style.borderColor = `${T.glow}08`; e.currentTarget.style.background = `${T.s1}60`; }}
                    >
                      {c.logo}
                    </a>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── FEATURES ── */}
        <section className="px-6 md:px-10 pb-20 max-w-[900px] mx-auto">
          <div className="text-center mb-3" data-r>
            <p className="text-[.65rem] tracking-[.3em] uppercase mb-2" style={{ color: T.glow }}>Everything you need</p>
            <h2 style={{ fontSize: "clamp(1.5rem,3.5vw,2.3rem)", fontWeight: 700, color: T.text, letterSpacing: "-0.02em" }}>
              Stop guessing. Start watching.
            </h2>
            <p className="text-[.85rem] mt-2 max-w-md mx-auto" style={{ color: T.muted }}>Every tool to understand what your users actually do.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-8" data-r>
            <Feat jp="⦿" title="Full Recording" sub="Every click, scroll, resize, and DOM change. 15KB SDK that won't slow your site down." />
            <Feat jp="▶" title="Pixel-Perfect Replay" sub="Watch sessions exactly as your users experienced them. Full CSS, responsive, real-time." />
            <Feat jp="⚡" title="Error Tracking" sub="JS errors and failed network requests pinned right on the timeline. Click to jump." />
            <Feat jp="↔" title="Network Inspector" sub="Every API call with status, timing, and payload. See exactly what failed and why." />
            <Feat jp="»" title="Smart Skip" sub="Dead time auto-skips at 16x speed. You only watch what matters." />
            <Feat jp="◑" title="Privacy First" sub="All inputs masked by default. No cookies. No third-party tracking. Your data stays yours." />
          </div>
        </section>

        {/* ── CODE ── */}
        <section className="px-6 md:px-10 pb-20 max-w-[600px] mx-auto">
          <div className="text-center mb-8" data-r>
            <p className="text-[.65rem] tracking-[.3em] uppercase mb-2" style={{ color: T.glow }}>Setup in 30 seconds</p>
            <h2 style={{ fontSize: "clamp(1.5rem,3.5vw,2.3rem)", fontWeight: 700, color: T.text, letterSpacing: "-0.02em" }}>
              Two lines. That&apos;s it.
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
                  <span style={{ color: T.glow }}>&lt;script</span> <span style={{ color: "#c4b5fd" }}>src</span>=<span style={{ color: T.text }}>&quot;https://sdk.galacha.me/sdk/latest/galacha.umd.js&quot;</span><span style={{ color: T.glow }}>&gt;&lt;/script&gt;</span>{"\n"}
                  <span style={{ color: T.glow }}>&lt;script&gt;</span>{"\n"}
                  {"  "}<span style={{ color: T.text }}>Galacha</span>.<span style={{ color: T.glow }}>init</span>({"{"} <span style={{ color: "#c4b5fd" }}>projectKey</span>: <span style={{ color: T.text }}>&apos;YOUR_KEY&apos;</span> {"}"});{"\n"}
                  <span style={{ color: T.glow }}>&lt;/script&gt;</span>
                </code>
              </pre>
            </div>
          </div>
        </section>

        {/* ── PRICING ── */}
        <section className="px-6 md:px-10 pb-20 max-w-[900px] mx-auto">
          <div className="text-center mb-8" data-r>
            <p className="text-[.65rem] tracking-[.3em] uppercase mb-2" style={{ color: T.glow }}>Pricing</p>
            <h2 style={{ fontSize: "clamp(1.5rem,3.5vw,2.3rem)", fontWeight: 700, color: T.text, letterSpacing: "-0.02em" }}>
              Cheaper than losing customers
            </h2>
            <p className="text-[.85rem] mt-2 max-w-md mx-auto" style={{ color: T.muted }}>No subscriptions. No surprises. Pay per session, starting at free.</p>
          </div>

          {/* Free tier highlight */}
          <div data-r className="relative rounded-xl p-6 overflow-hidden mb-4 text-center" style={{ background: `${T.s1}80`, backdropFilter: "blur(20px)", border: `1px solid ${T.glow}15` }}>
            <span className="absolute top-2 right-4" style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "3rem", color: `${T.glow}06` }}>F</span>
            <p className="text-[.65rem] tracking-[.3em] uppercase mb-1" style={{ color: T.glow }}>Free forever</p>
            <p className="text-[2rem] font-bold" style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}>2,000 <span className="text-[.9rem] font-normal" style={{ color: T.muted }}>sessions/mo</span></p>
            <p className="text-[.7rem] mt-1" style={{ color: T.faint }}>No credit card. No limits on features.</p>
          </div>

          {/* Sliding scale */}
          <div data-r className="rounded-xl p-5 overflow-hidden" style={{ background: `${T.s1}80`, backdropFilter: "blur(20px)", border: `1px solid ${T.glow}06` }}>
            <p className="text-[.65rem] tracking-[.3em] uppercase mb-4 text-center" style={{ color: T.glow }}>Need more? Buy any amount</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { n: "10K", rate: "2.50" },
                { n: "50K", rate: "2.00" },
                { n: "100K", rate: "1.50" },
              ].map((e) => (
                <div key={e.n} className="rounded-lg py-2.5 px-2" style={{ background: `${T.glow}06` }}>
                  <p className="text-[1rem] font-bold" style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}>{e.n}</p>
                  <p className="text-[.65rem]" style={{ color: T.glow }}>TZS {e.rate}/ea</p>
                </div>
              ))}
            </div>
            <p className="text-center text-[.68rem] mt-4" style={{ color: T.faint }}>
              Buy more → pay less. 100K+ contact us.
            </p>
          </div>
        </section>

        <Kiri kanji="書" />

        {/* ── DOCS ── */}
        <section className="px-6 md:px-10 pb-20 max-w-[900px] mx-auto">
          <div className="text-center mb-8" data-r>
            <p className="text-[.65rem] tracking-[.3em] uppercase mb-2" style={{ color: T.glow }}>Docs</p>
            <h2 style={{ fontSize: "clamp(1.5rem,3.5vw,2.3rem)", fontWeight: 700, color: T.text, letterSpacing: "-0.02em" }}>
              Everything, written down
            </h2>
            <p className="text-[.85rem] mt-2 max-w-md mx-auto" style={{ color: T.muted }}>
              Install guides, config reference, privacy controls. All at{" "}
              <a
                href="https://docs.galacha.me/"
                target="_blank"
                rel="noopener"
                className="no-underline transition-colors"
                style={{ color: T.glow }}
              >
                docs.galacha.me
              </a>
              .
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" data-r>
            {[
              {
                title: "Quickstart",
                sub: "Five minutes. Four steps. Zero to first replay.",
                href: "https://docs.galacha.me/docs/quickstart",
              },
              {
                title: "Web",
                sub: "HTML, Next.js, Vite, Vue, Svelte. One script tag.",
                href: "https://docs.galacha.me/docs/platforms/web",
              },
              {
                title: "React Native",
                sub: "Native frames, touch trails, TouchCaptureView.",
                href: "https://docs.galacha.me/docs/platforms/react-native",
              },
              {
                title: "Privacy",
                sub: "Strict defaults. Mask what you want, keep the rest.",
                href: "https://docs.galacha.me/docs/features/privacy",
              },
              {
                title: "Touch trails",
                sub: "How swipes, taps, and gestures show up in replays.",
                href: "https://docs.galacha.me/docs/features/touches",
              },
              {
                title: "Configuration",
                sub: "Every option the SDK accepts. Web + RN, side by side.",
                href: "https://docs.galacha.me/docs/api",
              },
            ].map((d) => (
              <a
                key={d.href}
                href={d.href}
                target="_blank"
                rel="noopener"
                className="group relative p-4 rounded-xl no-underline overflow-hidden transition-all duration-300"
                style={{
                  background: `${T.s1}80`,
                  backdropFilter: "blur(20px)",
                  border: `1px solid ${T.glow}08`,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = `${T.glow}0a`;
                  e.currentTarget.style.borderColor = `${T.glow}25`;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = `${T.s1}80`;
                  e.currentTarget.style.borderColor = `${T.glow}08`;
                }}
              >
                <div className="flex items-start justify-between mb-1.5">
                  <h3
                    className="text-[.88rem] font-bold"
                    style={{ fontFamily: "'Noto Serif JP',serif", color: T.text }}
                  >
                    <span
                      className="inline-block w-2 h-px mr-2 align-middle rounded-full"
                      style={{ background: T.glow }}
                    />
                    {d.title}
                  </h3>
                  <span
                    className="text-[.85rem] transition-transform duration-300 group-hover:translate-x-0.5"
                    style={{ color: T.faint }}
                  >
                    ↗
                  </span>
                </div>
                <p className="text-[.72rem] leading-relaxed" style={{ color: T.muted }}>
                  {d.sub}
                </p>
              </a>
            ))}
          </div>

          <div className="mt-6 text-center" data-r>
            <a
              href="https://docs.galacha.me/"
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full text-[.72rem] font-medium tracking-[.1em] uppercase no-underline transition-all duration-300"
              style={{
                border: `1px solid ${T.glow}30`,
                color: T.glow,
                background: `${T.glow}06`,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = `${T.glow}12`;
                e.currentTarget.style.borderColor = `${T.glow}50`;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = `${T.glow}06`;
                e.currentTarget.style.borderColor = `${T.glow}30`;
              }}
            >
              Open full docs <span>→</span>
            </a>
          </div>
        </section>

        {/* ── CTA ── */}
        <section className="py-24 px-6 text-center relative overflow-hidden">
          <div className="absolute" style={{ top: "45%", left: "50%", width: "40vw", height: "28vw", transform: "translate(-50%,-50%)", background: `radial-gradient(ellipse,${T.glow}0a 0%,${T.deep}05 40%,transparent 70%)`, filter: "blur(60px)", animation: "b1 5s ease-in-out infinite alternate" }} />
          <div className="absolute pointer-events-none select-none" style={{ top: "50%", left: "50%", transform: "translate(-50%,-50%)", fontFamily: "'Noto Serif JP',serif", fontWeight: 900, fontSize: "clamp(10rem,25vw,18rem)", color: `${T.glow}03`, lineHeight: 1 }}>G</div>

          <h2 data-r className="relative z-[2]" style={{ fontSize: "clamp(1.8rem,5vw,3.2rem)", fontWeight: 700, color: T.text, letterSpacing: "-0.02em" }}>
            Your users are telling you<br /><span style={{ color: T.glow }}>something right now</span>
          </h2>
          <p data-r className="relative z-[2] text-[.85rem] mt-3 mb-8 max-w-sm mx-auto" style={{ color: T.faint }}>2,000 sessions free every month. No credit card. Start recording in 30 seconds.</p>
          <Link href="/register" data-r className="relative z-[2] inline-block px-9 py-3 rounded-xl text-[.82rem] font-semibold tracking-[.06em] no-underline transition-all duration-300" style={{ background: `linear-gradient(135deg,${T.deep},${T.glow})`, color: "#fff", boxShadow: `0 4px 30px ${T.deep}45` }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; }}>
            Start Free
          </Link>
        </section>

        {/* ── FOOTER ── */}
        <footer className="py-6 px-6 text-center" style={{ borderTop: `1px solid ${T.glow}06` }}>
          <div className="inline-flex items-center justify-center w-8 h-8 rounded-lg mb-2.5" style={{ background: `linear-gradient(135deg,${T.deep}40,${T.glow}30)`, border: `1px solid ${T.glow}15` }}>
            <span style={{ fontFamily: "'Noto Serif JP',serif", fontWeight: 900, color: T.glow, fontSize: ".9rem" }}>ガ</span>
          </div>
          <p className="text-[.65rem] tracking-[.05em]" style={{ color: T.faint }}>Galacha Logs — Tanzania</p>
        </footer>

        {/* ── WhatsApp floating button ── */}
        <a
          href="https://wa.me/255745744936"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat on WhatsApp"
          className="fixed bottom-6 right-6 z-[9999] w-14 h-14 rounded-full flex items-center justify-center transition-all duration-300"
          style={{
            background: `linear-gradient(135deg, ${T.deep}, ${T.glow})`,
            boxShadow: `0 4px 24px ${T.deep}60`,
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = "scale(1.1)"; e.currentTarget.style.boxShadow = `0 6px 32px ${T.deep}80`; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = "scale(1)"; e.currentTarget.style.boxShadow = `0 4px 24px ${T.deep}60`; }}
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" fill="#fff"/>
            <path d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2 22l4.832-1.438A9.955 9.955 0 0012 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18a7.96 7.96 0 01-4.108-1.14l-.292-.174-3.06.91.91-3.06-.174-.292A7.96 7.96 0 014 12c0-4.411 3.589-8 8-8s8 3.589 8 8-3.589 8-8 8z" fill="#fff" opacity=".4"/>
          </svg>
        </a>
      </div>
    </>
  );
}
