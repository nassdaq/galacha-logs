"use client";

import { useState } from "react";
import { Copy, Check } from "@phosphor-icons/react";
import type { Project } from "@/lib/types";

interface Props {
  project: Project | null;
}

export default function ApiKeyCard({ project }: Props) {
  const [copied, setCopied] = useState(false);

  if (!project) {
    return (
      <div
        className="h-[178px] rounded-[22px] animate-pulse"
        style={{ background: "#12121a" }}
      />
    );
  }

  const masked =
    project.api_key.slice(0, 8) + "••••••••" + project.api_key.slice(-8);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(project.api_key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard not available */
    }
  };

  return (
    <div
      className="h-[178px] rounded-[22px] relative overflow-hidden"
      style={{
        background: "linear-gradient(160deg, #1a1a36 0%, #13132a 45%, #1c1438 100%)",
        border: "1px solid rgba(255,255,255,0.07)",
        boxShadow:
          "0 12px 48px rgba(0,0,0,0.7), 0 4px 12px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.3)",
      }}
    >
      {/* Glass top-edge reflection */}
      <div
        className="absolute inset-x-0 top-0 h-1/2 pointer-events-none z-[4]"
        style={{
          background:
            "linear-gradient(180deg, rgba(255,255,255,0.03) 0%, transparent 100%)",
        }}
      />

      {/* Conic gradient orb — holographic angular sweep */}
      <div
        className="absolute w-[200px] h-[200px] rounded-full z-[1]"
        style={{
          top: "-50px",
          right: "10px",
          background:
            "conic-gradient(from 200deg at 50% 50%, rgba(100,30,200,0.7) 0deg, rgba(160,50,240,0.65) 40deg, rgba(220,70,200,0.5) 80deg, rgba(240,100,170,0.4) 120deg, rgba(200,130,220,0.2) 160deg, rgba(130,100,220,0.15) 200deg, rgba(80,50,180,0.3) 240deg, rgba(60,30,160,0.5) 280deg, rgba(80,20,200,0.65) 320deg, rgba(100,30,200,0.7) 360deg)",
          filter: "blur(20px)",
          opacity: 0.95,
        }}
      />

      {/* Hot center — vivid purple core */}
      <div
        className="absolute w-[100px] h-[100px] rounded-full z-[2]"
        style={{
          top: "-5px",
          right: "60px",
          background:
            "radial-gradient(circle, rgba(180,60,255,0.8) 0%, rgba(150,40,230,0.4) 35%, transparent 65%)",
        }}
      />

      {/* Pink kiss */}
      <div
        className="absolute w-20 h-20 rounded-full z-[3]"
        style={{
          top: "20px",
          right: "40px",
          background:
            "radial-gradient(circle, rgba(255,80,200,0.35) 0%, transparent 60%)",
          filter: "blur(6px)",
        }}
      />

      {/* Card noise overlay */}
      <div
        className="absolute inset-0 z-[5] pointer-events-none opacity-[0.04]"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
          backgroundSize: "100px 100px",
        }}
      />

      {/* Card content */}
      <div className="relative z-[6] p-5 h-full flex flex-col justify-between">
        <div className="flex items-start justify-between">
          {/* Chip — embossed gold */}
          <div
            className="w-[38px] h-[28px] rounded-[6px] grid grid-cols-2 grid-rows-2 gap-[1.5px] p-[4px_5px] relative"
            style={{
              background: "linear-gradient(150deg, #f0b830, #c08018)",
              boxShadow:
                "0 3px 8px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.4), inset 0 -1px 1px rgba(0,0,0,0.3), 0 0 0 0.5px rgba(255,255,255,0.08)",
            }}
          >
            <span className="bg-[rgba(150,90,10,0.4)] rounded-[1px]" />
            <span className="bg-[rgba(150,90,10,0.4)] rounded-[1px]" />
            <span className="bg-[rgba(150,90,10,0.4)] rounded-[1px]" />
            <span className="bg-[rgba(150,90,10,0.4)] rounded-[1px]" />
          </div>

          <span
            className="text-[34px] font-extrabold italic text-white z-[7]"
            style={{
              textShadow:
                "0 2px 20px rgba(0,0,0,0.6), 0 0 50px rgba(140,70,240,0.3), 0 0 80px rgba(140,70,240,0.15)",
            }}
          >
            Gala
          </span>
        </div>

        <div>
          <p
            className="text-white/90 font-mono text-sm tracking-wider mb-2"
            style={{ textShadow: "0 1px 3px rgba(0,0,0,0.4)" }}
          >
            {masked}
          </p>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10.5px] text-white/[0.28]">Project</p>
              <p
                className="text-white font-semibold text-[15.5px]"
                style={{ textShadow: "0 1px 3px rgba(0,0,0,0.4)" }}
              >
                {project.name}
              </p>
            </div>
            <button
              onClick={handleCopy}
              className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
              style={{
                background: "rgba(255,255,255,0.08)",
              }}
            >
              {copied ? (
                <Check weight="duotone" size={16} className="text-white" />
              ) : (
                <Copy weight="duotone" size={16} className="text-white/70" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
