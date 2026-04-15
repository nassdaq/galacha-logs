"use client";

/**
 * Super Galacha — floating AI assistant.
 *
 * A right-side chat popup available on every dashboard page. Knows what
 * page the user is on via usePathname() and sends that as context to the
 * backend so the assistant can answer with relevant data already hydrated.
 *
 * Client keeps chat history in local state (ephemeral per tab). Backend
 * is stateless — every request includes the full history.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";
import {
  Robot,
  PaperPlaneTilt,
  X,
  Sparkle,
  Warning,
  ArrowClockwise,
} from "@phosphor-icons/react";

type ChatRole = "user" | "assistant";
interface ChatMsg {
  id: string;
  role: ChatRole;
  content: string;
  ts: number;
}

// ─────────────────────────────────────────────
// Route → context parser
// ─────────────────────────────────────────────
interface RouteContext {
  projectId: string | null;
  page: string;
  sessionId?: string;
  bucketFingerprint?: string;
}

function parseRoute(pathname: string | null): RouteContext {
  if (!pathname) return { projectId: null, page: "unknown" };

  // /projects/[id]/intelligence/buckets/[fingerprint]
  let m = pathname.match(
    /^\/projects\/([^/]+)\/intelligence\/buckets\/([^/]+)/,
  );
  if (m) {
    return {
      projectId: m[1],
      page: "bucket",
      bucketFingerprint: decodeURIComponent(m[2]),
    };
  }

  // /projects/[id]/intelligence/config
  m = pathname.match(/^\/projects\/([^/]+)\/intelligence\/config/);
  if (m) return { projectId: m[1], page: "intelligence" };

  // /projects/[id]/intelligence
  m = pathname.match(/^\/projects\/([^/]+)\/intelligence/);
  if (m) return { projectId: m[1], page: "intelligence" };

  // /projects/[id]/analytics
  m = pathname.match(/^\/projects\/([^/]+)\/analytics/);
  if (m) return { projectId: m[1], page: "analytics" };

  // /projects/[id]
  m = pathname.match(/^\/projects\/([^/]+)$/);
  if (m) return { projectId: m[1], page: "project" };

  // /sessions/[id]
  m = pathname.match(/^\/sessions\/([^/]+)/);
  if (m) {
    // We don't know the project id from this route alone. The UI may hold it
    // in context, but for v1 we send sessionId without projectId and let
    // the user pick a project context via the picker inside the chat.
    return { projectId: null, page: "session", sessionId: m[1] };
  }

  return { projectId: null, page: "unknown" };
}

// ─────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────
export default function SuperGalacha() {
  const pathname = usePathname();
  const route = useMemo(() => parseRoute(pathname), [pathname]);

  // Hide on auth/landing routes — only show inside the dashboard shell.
  const isDashboardRoute =
    pathname?.startsWith("/projects") ||
    pathname?.startsWith("/sessions") ||
    pathname?.startsWith("/dashboard") ||
    pathname?.startsWith("/settings") ||
    pathname?.startsWith("/admin");

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingProjectId, setPendingProjectId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Reset state when project changes.
  useEffect(() => {
    if (route.projectId && route.projectId !== pendingProjectId) {
      setPendingProjectId(route.projectId);
      setMessages([]);
      setError(null);
    }
  }, [route.projectId, pendingProjectId]);

  // Auto-scroll on new message.
  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open, sending]);

  // Focus input on open.
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [open]);

  // External open — listen for `super-galacha:open` custom event + optional prefill.
  useEffect(() => {
    function handler(e: Event) {
      const ce = e as CustomEvent<{ prefill?: string }>;
      setOpen(true);
      if (ce.detail?.prefill) {
        setInput(ce.detail.prefill);
      }
    }
    window.addEventListener("super-galacha:open", handler as EventListener);
    return () =>
      window.removeEventListener("super-galacha:open", handler as EventListener);
  }, []);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;
      if (!route.projectId) {
        setError(
          "Super Galacha needs a project context — open a project first.",
        );
        return;
      }

      setError(null);
      const userMsg: ChatMsg = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed,
        ts: Date.now(),
      };
      const history = [...messages, userMsg];
      setMessages(history);
      setInput("");
      setSending(true);

      try {
        const resp = await api.chatSuperGalacha(route.projectId, {
          messages: history.map((m) => ({ role: m.role, content: m.content })),
          context: {
            page: route.page,
            session_id: route.sessionId,
            bucket_fingerprint: route.bucketFingerprint,
          },
        });
        setMessages([
          ...history,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: resp.reply,
            ts: Date.now(),
          },
        ]);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setSending(false);
      }
    },
    [messages, route.projectId, route.page, route.sessionId, route.bucketFingerprint, sending],
  );

  if (!isDashboardRoute) return null;

  return (
    <>
      {/* ── Floating button ── */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Super Galacha AI assistant"
        className="fixed z-50 flex items-center justify-center rounded-full transition-all duration-200"
        style={{
          bottom: 20,
          right: 20,
          width: 54,
          height: 54,
          background:
            "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
          boxShadow: open
            ? "0 10px 40px rgba(124,58,237,0.5)"
            : "0 6px 30px rgba(124,58,237,0.35)",
          transform: open ? "scale(0.95)" : "scale(1)",
        }}
      >
        {open ? (
          <X weight="bold" size={22} style={{ color: "#fff" }} />
        ) : (
          <Robot weight="duotone" size={26} style={{ color: "#fff" }} />
        )}
        {!open && messages.length > 0 && (
          <span
            className="absolute top-0 right-0 text-[9px] font-semibold rounded-full px-1.5 py-0.5"
            style={{
              backgroundColor: "#22c55e",
              color: "#fff",
              transform: "translate(25%,-25%)",
            }}
          >
            {messages.length}
          </span>
        )}
      </button>

      {/* ── Chat panel ── */}
      {open && (
        <div
          className="fixed z-50 flex flex-col rounded-2xl overflow-hidden"
          style={{
            bottom: 88,
            right: 20,
            width: "min(94vw, 400px)",
            height: "min(80vh, 640px)",
            backgroundColor: "var(--t-panel-bg)",
            border: "1px solid var(--t-panel-border)",
            boxShadow: "0 20px 80px rgba(0,0,0,0.45)",
          }}
        >
          {/* Header */}
          <div
            className="flex items-center gap-2 px-4 py-3"
            style={{
              background:
                "linear-gradient(135deg, rgba(167,139,250,0.12), transparent)",
              borderBottom: "1px solid var(--t-panel-border)",
            }}
          >
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center"
              style={{
                background:
                  "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
              }}
            >
              <Robot weight="duotone" size={16} style={{ color: "#fff" }} />
            </div>
            <div className="flex-1 min-w-0">
              <div
                className="text-[13px] font-semibold flex items-center gap-1"
                style={{ color: "var(--t-text)" }}
              >
                Super Galacha
                <Sparkle weight="fill" size={10} style={{ color: "var(--t-glow)" }} />
              </div>
              <div
                className="text-[10px] truncate"
                style={{ color: "var(--t-text-faint)" }}
              >
                {route.page === "unknown"
                  ? "open a project page for context"
                  : `knows you're on: ${route.page}${route.bucketFingerprint ? ` · bucket ${route.bucketFingerprint.slice(0, 8)}` : ""}${route.sessionId ? ` · session ${route.sessionId.slice(0, 8)}` : ""}`}
              </div>
            </div>
            {messages.length > 0 && (
              <button
                onClick={() => {
                  setMessages([]);
                  setError(null);
                }}
                className="text-[10px] flex items-center gap-1 px-1.5 py-0.5 rounded"
                style={{ color: "var(--t-text-faint)" }}
                title="Clear chat"
              >
                <ArrowClockwise weight="duotone" size={11} />
                clear
              </button>
            )}
          </div>

          {/* Message list */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-3"
            style={{ backgroundColor: "var(--t-panel-bg)" }}
          >
            {messages.length === 0 && (
              <EmptyState
                route={route}
                onSuggest={(prompt) => {
                  setInput(prompt);
                  inputRef.current?.focus();
                }}
              />
            )}
            {messages.map((m) => (
              <MessageBubble key={m.id} msg={m} />
            ))}
            {sending && <TypingIndicator />}
            {error && (
              <div
                className="text-[11px] rounded-lg px-3 py-2 flex items-start gap-2"
                style={{
                  backgroundColor: "rgba(239,68,68,0.08)",
                  border: "1px solid rgba(239,68,68,0.3)",
                  color: "#ef4444",
                }}
              >
                <Warning weight="duotone" size={12} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-end gap-2 px-3 py-3"
            style={{ borderTop: "1px solid var(--t-panel-border)" }}
          >
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={1}
              placeholder={
                route.projectId
                  ? "Ask about this page…"
                  : "Open a project first"
              }
              disabled={!route.projectId || sending}
              className="flex-1 resize-none text-[12px] px-3 py-2 rounded-lg outline-none"
              style={{
                backgroundColor: "var(--t-well-bg)",
                border: "1px solid var(--t-panel-border)",
                color: "var(--t-text)",
                maxHeight: 120,
                minHeight: 40,
              }}
            />
            <button
              type="submit"
              disabled={!input.trim() || sending || !route.projectId}
              aria-label="Send"
              className="h-10 w-10 rounded-lg flex items-center justify-center transition-all disabled:opacity-40"
              style={{
                background:
                  "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                color: "#fff",
              }}
            >
              <PaperPlaneTilt weight="fill" size={16} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}

// ─────────────────────────────────────────────
// Message bubble
// ─────────────────────────────────────────────
function MessageBubble({ msg }: { msg: ChatMsg }) {
  const isUser = msg.role === "user";
  return (
    <div className={`flex gap-2 ${isUser ? "justify-end" : "justify-start"}`}>
      {!isUser && (
        <div
          className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5"
          style={{
            background:
              "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
          }}
        >
          <Robot weight="duotone" size={12} style={{ color: "#fff" }} />
        </div>
      )}
      <div
        className="max-w-[85%] rounded-xl px-3 py-2 text-[12px] leading-relaxed whitespace-pre-wrap break-words"
        style={
          isUser
            ? {
                background:
                  "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
                color: "#fff",
              }
            : {
                backgroundColor: "var(--t-well-bg)",
                border: "1px solid var(--t-panel-border)",
                color: "var(--t-text)",
              }
        }
      >
        {renderMarkdownLite(msg.content)}
      </div>
    </div>
  );
}

// Minimal markdown renderer — bold, inline code, bullet lines.
// Avoids pulling in a full markdown dep for this simple case.
function renderMarkdownLite(text: string): React.ReactNode {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
    const content = bulletMatch ? bulletMatch[1] : line;
    return (
      <div key={i} className={bulletMatch ? "pl-3 relative" : ""}>
        {bulletMatch && (
          <span
            className="absolute left-0 top-1.5 w-1 h-1 rounded-full"
            style={{ backgroundColor: "currentColor", opacity: 0.6 }}
          />
        )}
        {renderInline(content)}
      </div>
    );
  });
}

function renderInline(text: string): React.ReactNode {
  // Split on inline code, then bold, keeping matches.
  const segments = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith("`") && seg.endsWith("`")) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded font-mono text-[11px]"
          style={{
            backgroundColor: "rgba(255,255,255,0.08)",
            color: "inherit",
          }}
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    if (seg.startsWith("**") && seg.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold">
          {seg.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{seg}</span>;
  });
}

function TypingIndicator() {
  return (
    <div className="flex gap-2 items-center">
      <div
        className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
        style={{
          background:
            "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
        }}
      >
        <Robot weight="duotone" size={12} style={{ color: "#fff" }} />
      </div>
      <div
        className="flex gap-1 px-3 py-2 rounded-xl"
        style={{
          backgroundColor: "var(--t-well-bg)",
          border: "1px solid var(--t-panel-border)",
        }}
      >
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: "var(--t-glow)",
              animation: `superGalachaBounce 1.2s infinite ${i * 0.15}s`,
            }}
          />
        ))}
      </div>
      <style jsx>{`
        @keyframes superGalachaBounce {
          0%,
          60%,
          100% {
            opacity: 0.3;
            transform: translateY(0);
          }
          30% {
            opacity: 1;
            transform: translateY(-3px);
          }
        }
      `}</style>
    </div>
  );
}

// ─────────────────────────────────────────────
// Empty state — suggestions tailored to the current page
// ─────────────────────────────────────────────
function EmptyState({
  route,
  onSuggest,
}: {
  route: RouteContext;
  onSuggest: (prompt: string) => void;
}) {
  const suggestions = getSuggestions(route);
  return (
    <div className="flex flex-col items-center text-center py-4 gap-3">
      <div
        className="w-14 h-14 rounded-full flex items-center justify-center"
        style={{
          background:
            "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
          boxShadow: "0 8px 30px rgba(124,58,237,0.3)",
        }}
      >
        <Robot weight="duotone" size={28} style={{ color: "#fff" }} />
      </div>
      <div>
        <p
          className="text-[13px] font-semibold"
          style={{ color: "var(--t-text)" }}
        >
          Hi, I&apos;m Super Galacha
        </p>
        <p
          className="text-[11px] mt-0.5"
          style={{ color: "var(--t-text-faint)" }}
        >
          I see what you&apos;re looking at and can explain it in plain words.
        </p>
      </div>
      <div className="flex flex-col gap-1.5 w-full mt-2">
        {suggestions.map((s) => (
          <button
            key={s}
            onClick={() => onSuggest(s)}
            className="text-left text-[11px] px-3 py-2 rounded-lg transition-colors"
            style={{
              backgroundColor: "var(--t-well-bg)",
              border: "1px solid var(--t-panel-border)",
              color: "var(--t-text-muted)",
            }}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function getSuggestions(route: RouteContext): string[] {
  switch (route.page) {
    case "analytics":
      return [
        "Explain what's happening in this analytics view.",
        "What's my biggest opportunity right now?",
        "Where are users dropping off the most?",
      ];
    case "intelligence":
      return [
        "Which bucket should I fix first and why?",
        "What patterns do you see across my top buckets?",
        "Summarise the main sources of friction.",
      ];
    case "bucket":
      return [
        "Explain this bucket in plain language.",
        "What is most likely causing this pattern?",
        "What should my team do about it this week?",
      ];
    case "session":
      return [
        "Walk me through what this user experienced.",
        "Why did this session fail?",
        "What could have prevented this drop-off?",
      ];
    case "project":
      return [
        "Give me a health check on this project.",
        "What should I look at first?",
        "Any worrying trends in recent sessions?",
      ];
    default:
      return [
        "Open a project to get started.",
        "What does Galacha see in my data?",
      ];
  }
}
