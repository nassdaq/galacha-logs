"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MagnifyingGlass, X, ArrowRight, File } from "@phosphor-icons/react";
import { searchDocs, searchIndex } from "@/lib/search-index";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function SearchDialog({ open, onClose }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  const results = useMemo(() => {
    return query.trim() ? searchDocs(query) : searchIndex;
  }, [query]);

  // Focus input when opened, reset state when closed
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
      setActiveIdx(0);
    } else {
      setQuery("");
      setActiveIdx(0);
    }
  }, [open]);

  // Keyboard: Esc to close, arrows to navigate, Enter to go
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(i + 1, results.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const target = results[activeIdx];
        if (target) {
          router.push(target.path);
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, results, activeIdx, router, onClose]);

  // Keep the active result in view
  useEffect(() => {
    const el = document.querySelector(`[data-search-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[10vh] sm:pt-[14vh] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Search documentation"
    >
      {/* Backdrop */}
      <button
        className="absolute inset-0 bg-black/70 backdrop-blur-sm cursor-default"
        onClick={onClose}
        aria-label="Close search"
      />

      {/* Dialog */}
      <div
        className="relative w-full max-w-[560px] rounded-2xl border border-white/[0.08] bg-ink-1 overflow-hidden shadow-[0_40px_80px_rgba(0,0,0,0.6)]"
        style={{ boxShadow: "0 40px 80px rgba(0,0,0,0.6), 0 0 0 1px rgba(137,82,241,0.12)" }}
      >
        {/* Input */}
        <div className="flex items-center gap-3 px-4 h-14 border-b border-white/[0.06]">
          <MagnifyingGlass size={16} weight="regular" className="text-white/40 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Search the docs..."
            className="flex-1 bg-transparent outline-none border-none text-[14px] text-white placeholder:text-white/30 font-sans"
          />
          <button
            onClick={onClose}
            className="w-6 h-6 rounded-md flex items-center justify-center text-white/40 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X size={12} weight="bold" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[50vh] overflow-y-auto py-2">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-[13px] text-white/50">No results for &ldquo;{query}&rdquo;</p>
              <p className="text-[11px] text-white/30 mt-1">
                Try another term, or{" "}
                <a
                  href={"https://wa.me/255745744936?text=" + encodeURIComponent("wanna talk about galacha")}
                  className="text-brand hover:underline"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  ask on WhatsApp
                </a>
                .
              </p>
            </div>
          ) : (
            results.map((r, i) => {
              const active = i === activeIdx;
              return (
                <button
                  key={r.path}
                  data-search-idx={i}
                  onClick={() => {
                    router.push(r.path);
                    onClose();
                  }}
                  onMouseEnter={() => setActiveIdx(i)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                    active ? "bg-brand/[0.12]" : "hover:bg-white/[0.03]"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      active ? "bg-brand/20 text-brand" : "bg-white/[0.04] text-white/40"
                    }`}
                  >
                    <File size={14} weight="duotone" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-white truncate">
                        {r.title}
                      </span>
                      <span className="text-[10px] font-mono text-white/30 truncate">{r.path}</span>
                    </div>
                    <div className="text-[12px] text-white/50 mt-0.5 line-clamp-1">
                      {r.description}
                    </div>
                  </div>
                  <ArrowRight
                    size={13}
                    weight="bold"
                    className={`shrink-0 mt-1 transition-all ${
                      active ? "text-brand translate-x-0.5" : "text-white/20"
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>

        {/* Footer with hints */}
        <div className="flex items-center justify-between px-4 h-10 border-t border-white/[0.06] bg-white/[0.01] text-[10px] font-mono text-white/35">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="bg-white/5 border border-white/10 rounded px-1.5 py-0.5">↑↓</kbd>
              navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="bg-white/5 border border-white/10 rounded px-1.5 py-0.5">↵</kbd>
              open
            </span>
            <span className="flex items-center gap-1">
              <kbd className="bg-white/5 border border-white/10 rounded px-1.5 py-0.5">esc</kbd>
              close
            </span>
          </div>
          <span>{results.length} results</span>
        </div>
      </div>
    </div>
  );
}
