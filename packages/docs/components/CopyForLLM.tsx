"use client";

import { useState, useRef, useEffect } from "react";
import { Copy, Check, Sparkle, CaretDown } from "@phosphor-icons/react";

/**
 * "Copy for LLM" . a split button that copies the current doc page as a
 * plain-text / markdown blob you can paste into Claude, Cursor, or ChatGPT.
 *
 * How it works: we grab the nearest <article class="mdx"> element, walk its
 * DOM, and serialize headings, paragraphs, lists, tables, and code blocks
 * into Markdown. No server round-trip, no LLM call.
 */
export default function CopyForLLM() {
  const [copied, setCopied] = useState<null | "md" | "url">(null);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("click", handler);
    return () => window.removeEventListener("click", handler);
  }, [open]);

  const serialize = (article: HTMLElement): string => {
    const out: string[] = [];

    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) return;
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();

      switch (tag) {
        case "h1":
          out.push(`# ${el.textContent?.trim() ?? ""}`, "");
          return;
        case "h2":
          out.push(`## ${el.textContent?.trim() ?? ""}`, "");
          return;
        case "h3":
          out.push(`### ${el.textContent?.trim() ?? ""}`, "");
          return;
        case "h4":
          out.push(`#### ${el.textContent?.trim() ?? ""}`, "");
          return;
        case "p":
          out.push(el.textContent?.trim() ?? "", "");
          return;
        case "ul":
        case "ol":
          Array.from(el.children).forEach((li, i) => {
            const bullet = tag === "ol" ? `${i + 1}.` : "-";
            out.push(`${bullet} ${li.textContent?.trim() ?? ""}`);
          });
          out.push("");
          return;
        case "pre": {
          const code = el.querySelector("code");
          const text = (code?.textContent ?? el.textContent ?? "").replace(/\n$/, "");
          out.push("```", text, "```", "");
          return;
        }
        case "blockquote":
          out.push(`> ${el.textContent?.trim() ?? ""}`, "");
          return;
        case "table": {
          const rows = Array.from(el.querySelectorAll("tr"));
          if (rows.length === 0) return;
          const headers = Array.from(rows[0].querySelectorAll("th,td")).map(
            (c) => c.textContent?.trim() ?? "",
          );
          out.push(`| ${headers.join(" | ")} |`);
          out.push(`| ${headers.map(() => "---").join(" | ")} |`);
          rows.slice(1).forEach((row) => {
            const cells = Array.from(row.querySelectorAll("th,td")).map(
              (c) => c.textContent?.trim().replace(/\n/g, " ") ?? "",
            );
            out.push(`| ${cells.join(" | ")} |`);
          });
          out.push("");
          return;
        }
        case "hr":
          out.push("---", "");
          return;
        default:
          // Recurse into containers
          Array.from(el.childNodes).forEach(walk);
      }
    };

    Array.from(article.childNodes).forEach(walk);
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  };

  const handleCopyMarkdown = async () => {
    try {
      const article = document.querySelector<HTMLElement>("article.mdx");
      if (!article) return;

      const title = article.querySelector("h1")?.textContent?.trim() ?? "Galacha docs";
      const url = typeof window !== "undefined" ? window.location.href : "";
      const body = serialize(article);

      const blob =
        `# ${title}\n` +
        `_Source: ${url}_\n\n` +
        body;

      await navigator.clipboard.writeText(blob);
      setCopied("md");
      setOpen(false);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* no-op */
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied("url");
      setOpen(false);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* no-op */
    }
  };

  return (
    <div ref={wrapRef} className="not-prose relative inline-flex items-stretch">
      <button
        onClick={handleCopyMarkdown}
        className="flex items-center gap-1.5 h-8 pl-3 pr-2.5 rounded-l-lg border border-brand/30 bg-brand/[0.06] text-brand hover:bg-brand/[0.12] hover:border-brand/50 transition-colors cursor-pointer font-mono text-[11px] uppercase tracking-[0.08em]"
        aria-label="Copy this page as markdown for LLMs"
      >
        {copied === "md" ? (
          <>
            <Check size={12} weight="bold" /> copied
          </>
        ) : (
          <>
            <Sparkle size={12} weight="duotone" /> copy for llm
          </>
        )}
      </button>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center justify-center h-8 w-7 rounded-r-lg border border-l-0 border-brand/30 bg-brand/[0.06] text-brand hover:bg-brand/[0.12] hover:border-brand/50 transition-colors cursor-pointer"
        aria-label="More copy options"
      >
        <CaretDown size={10} weight="bold" />
      </button>

      {open && (
        <div
          className="absolute top-[calc(100%+4px)] right-0 min-w-[220px] rounded-lg border border-white/10 bg-ink-2 backdrop-blur-md shadow-[0_16px_40px_rgba(0,0,0,0.6)] py-1 z-50"
          role="menu"
        >
          <button
            onClick={handleCopyMarkdown}
            className="w-full flex items-start gap-2 px-3 py-2 text-left hover:bg-white/5 transition-colors cursor-pointer"
            role="menuitem"
          >
            <Sparkle size={14} weight="duotone" className="text-brand mt-0.5 shrink-0" />
            <div>
              <div className="text-[12px] text-white font-medium">Copy as markdown</div>
              <div className="text-[10px] text-white/40">Entire page, ready to paste into an LLM</div>
            </div>
          </button>
          <button
            onClick={handleCopyUrl}
            className="w-full flex items-start gap-2 px-3 py-2 text-left hover:bg-white/5 transition-colors cursor-pointer"
            role="menuitem"
          >
            <Copy size={14} weight="duotone" className="text-white/50 mt-0.5 shrink-0" />
            <div>
              <div className="text-[12px] text-white font-medium">Copy page URL</div>
              <div className="text-[10px] text-white/40">
                {copied === "url" ? "Copied!" : "Just the link, not the content"}
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
