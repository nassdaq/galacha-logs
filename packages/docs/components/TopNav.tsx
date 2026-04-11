"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import SearchDialog from "./SearchDialog";

export default function TopNav() {
  const [searchOpen, setSearchOpen] = useState(false);

  // Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <>
      <nav className="fixed top-0 left-0 right-0 z-50 h-[56px] flex items-center gap-4 px-6 md:px-8 backdrop-blur-[14px] bg-ink-0/[0.85] border-b border-white/[0.06]">
        {/* Logo */}
        <Link href="/" className="flex items-baseline gap-2 no-underline shrink-0 group">
          <span
            className="text-[26px] leading-none font-semibold translate-y-[2px] transition-transform group-hover:scale-[1.08]"
            style={{
              color: "#8952f1",
              textShadow: "0 0 24px rgba(137,82,241,0.4)",
              fontFamily:
                "'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic', system-ui, sans-serif",
            }}
            aria-label="Galacha"
          >
            ガ
          </span>
          <span className="text-[15px] font-medium tracking-[-0.01em] text-white">galacha</span>
          <span className="text-[11px] font-mono text-white/40 ml-0.5 uppercase tracking-[0.12em]">
            docs
          </span>
        </Link>

        {/* Search trigger */}
        <button
          onClick={() => setSearchOpen(true)}
          className="hidden md:flex items-center gap-2 flex-1 max-w-[320px] ml-6 h-[34px] px-3 rounded-lg bg-white/[0.03] border border-white/[0.08] hover:border-white/[0.15] hover:bg-white/[0.05] transition-colors cursor-text text-left"
          aria-label="Search docs"
        >
          <MagnifyingGlass size={14} weight="regular" className="text-white/40 shrink-0" />
          <span className="text-[13px] text-white/40 flex-1">Search the docs</span>
          <kbd className="text-[10px] font-mono text-white/40 bg-white/[0.05] rounded px-1.5 py-[1px] border border-white/[0.08]">
            ⌘K
          </kbd>
        </button>

        {/* Mobile search icon */}
        <button
          onClick={() => setSearchOpen(true)}
          className="md:hidden ml-auto w-9 h-9 rounded-lg flex items-center justify-center text-white/60 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          aria-label="Search docs"
        >
          <MagnifyingGlass size={16} weight="regular" />
        </button>

        <div className="flex-1 hidden md:block" />

        {/* Right cluster */}
        <div className="hidden md:flex items-center gap-2">
          <a
            href="https://galacha.me"
            className="inline-flex items-center h-[34px] px-4 rounded-lg text-[12px] font-semibold text-white no-underline transition-colors cursor-pointer"
            style={{ background: "linear-gradient(135deg, #8952f1, #6c2dff)" }}
          >
            Open dashboard →
          </a>
        </div>
      </nav>

      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
