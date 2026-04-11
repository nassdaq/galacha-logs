"use client";

import { useState } from "react";

interface Props {
  code: string;
  lang?: string;
  filename?: string;
}

/**
 * Plain code block with a copy button. Use this for the most important
 * snippets where copy-to-clipboard matters. MDX `pre` blocks still work
 * for everything else.
 */
export default function CodeBlock({ code, lang, filename }: Props) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="not-prose my-5 rounded-xl border border-white/[0.08] bg-[#0a0a0b] overflow-hidden group">
      {(filename || lang) && (
        <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.02]">
          <span className="text-[11px] font-mono text-white/40 tracking-wide">
            {filename || lang}
          </span>
          <button
            onClick={handleCopy}
            className="text-[10px] font-mono uppercase tracking-wider text-white/40 hover:text-brand transition-colors cursor-pointer"
            aria-label={copied ? "Copied" : "Copy code"}
          >
            {copied ? "copied" : "copy"}
          </button>
        </div>
      )}
      <pre className="!m-0 !border-0 !rounded-none !bg-transparent text-[13px] leading-relaxed">
        <code className="font-mono text-white/85">{code}</code>
      </pre>
      {!filename && !lang && (
        <button
          onClick={handleCopy}
          className="absolute top-3 right-3 px-2 py-1 rounded text-[10px] font-mono uppercase tracking-wider text-white/40 bg-white/5 border border-white/10 opacity-0 group-hover:opacity-100 transition-opacity hover:text-brand cursor-pointer"
          aria-label={copied ? "Copied" : "Copy code"}
        >
          {copied ? "copied" : "copy"}
        </button>
      )}
    </div>
  );
}
