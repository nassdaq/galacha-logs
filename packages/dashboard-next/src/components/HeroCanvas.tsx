"use client";

import { useEffect, useRef } from "react";

// ─── Mouse reveals scattered words about the product ────
// Clean void. Mouse acts as light. Words about Galacha
// appear when illuminated. Simple. Elegant.

const INK = "167,139,250";
const REVEAL_R = 140;

interface Word {
  text: string;
  x: number;
  y: number;
  size: number;
  rotation: number;
  weight: string;
  glow: boolean; // bright purple vs dim
}

// Words that describe what Galacha does
const WORD_DEFS = [
  { text: "session replay", size: 16, weight: "700", glow: true },
  { text: "every click recorded", size: 13, weight: "500", glow: true },
  { text: "pixel perfect", size: 14, weight: "600", glow: true },
  { text: "error tracking", size: 15, weight: "700", glow: true },
  { text: "network inspector", size: 13, weight: "500", glow: false },
  { text: "2 lines of code", size: 16, weight: "700", glow: true },
  { text: "DOM mutations", size: 11, weight: "400", glow: false },
  { text: "scroll depth", size: 12, weight: "500", glow: false },
  { text: "rage clicks", size: 14, weight: "600", glow: true },
  { text: "dead clicks", size: 12, weight: "500", glow: false },
  { text: "15KB SDK", size: 15, weight: "700", glow: true },
  { text: "privacy first", size: 14, weight: "600", glow: true },
  { text: "no cookies", size: 12, weight: "500", glow: false },
  { text: "inputs masked", size: 11, weight: "400", glow: false },
  { text: "smart skip", size: 13, weight: "600", glow: false },
  { text: "user journey", size: 13, weight: "500", glow: false },
  { text: "timeline", size: 14, weight: "600", glow: true },
  { text: "< 50ms latency", size: 12, weight: "500", glow: false },
  { text: "built in africa", size: 15, weight: "700", glow: true },
  { text: "free tier", size: 14, weight: "600", glow: true },
  { text: "mobile + desktop", size: 11, weight: "400", glow: false },
  { text: "viewport resize", size: 10, weight: "400", glow: false },
  { text: "CSS captured", size: 11, weight: "400", glow: false },
  { text: "team sharing", size: 12, weight: "500", glow: false },
];

export default function HeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const S = useRef({
    mouse: { x: -9999, y: -9999 },
    words: [] as Word[],
    w: 0, h: 0, raf: 0, time: 0, ready: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const st = S.current;

    const init = (w: number, h: number) => {
      // Place words in a grid-ish pattern then jitter — ensures full spread
      const cols = 6;
      const rows = Math.ceil(WORD_DEFS.length / cols);
      st.words = WORD_DEFS.map((def, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        // Base grid position
        let x = (col + 0.5) / cols;
        let y = (row + 0.5) / rows;
        // Jitter
        x += (Math.random() - 0.5) * 0.12;
        y += (Math.random() - 0.5) * 0.1;
        // Clamp to edges
        x = Math.max(0.03, Math.min(0.97, x));
        y = Math.max(0.05, Math.min(0.95, y));
        // Push away from center text zone
        if (Math.abs(x - 0.5) < 0.2 && Math.abs(y - 0.42) < 0.15) {
          x += x < 0.5 ? -0.15 : 0.15;
        }
        return {
          ...def,
          x, y,
          rotation: (Math.random() - 0.5) * 18,
        };
      });
      st.ready = true;
    };

    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const { width: w, height: h } = canvas.getBoundingClientRect();
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      st.w = w; st.h = h;
      if (!st.ready) init(w, h);
    };

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      st.mouse = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onLeave = () => { st.mouse = { x: -9999, y: -9999 }; };

    const frame = () => {
      const { w, h, words, mouse } = st;
      if (!w) { st.raf = requestAnimationFrame(frame); return; }
      st.time += 0.01;

      ctx.clearRect(0, 0, w, h);

      if (mouse.x < 0) { st.raf = requestAnimationFrame(frame); return; }

      // Mouse light glow
      const lg = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, REVEAL_R);
      lg.addColorStop(0, `rgba(${INK}, 0.025)`);
      lg.addColorStop(0.6, `rgba(${INK}, 0.008)`);
      lg.addColorStop(1, "transparent");
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, REVEAL_R, 0, Math.PI * 2);
      ctx.fill();

      // Reveal words
      for (const word of words) {
        const wx = word.x * w;
        const wy = word.y * h;
        const dx = wx - mouse.x;
        const dy = wy - mouse.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < REVEAL_R * 1.2) {
          const reveal = Math.pow(Math.max(0, 1 - dist / (REVEAL_R * 1.2)), 2);
          if (reveal < 0.01) continue;

          ctx.save();
          ctx.translate(wx, wy);
          ctx.rotate((word.rotation * Math.PI) / 180);

          ctx.font = `${word.weight} ${word.size}px "Montserrat", system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          if (word.glow) {
            // Bright purple with subtle glow
            ctx.shadowColor = `rgba(${INK}, ${reveal * 0.3})`;
            ctx.shadowBlur = 12;
            ctx.fillStyle = `rgba(${INK}, ${reveal * 0.55})`;
          } else {
            // Dim, quieter
            ctx.fillStyle = `rgba(160, 160, 175, ${reveal * 0.25})`;
          }

          ctx.fillText(word.text, 0, 0);
          ctx.shadowBlur = 0;
          ctx.restore();
        }
      }

      st.raf = requestAnimationFrame(frame);
    };

    resize();
    window.addEventListener("resize", resize);
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("mouseleave", onLeave);
    st.raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(st.raf);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full"
      style={{ zIndex: 0 }}
    />
  );
}
