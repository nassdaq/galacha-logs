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
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import {
  Robot,
  PaperPlaneTilt,
  X,
  Warning,
  ArrowClockwise,
  Stack,
  Play,
  Eye,
} from "@phosphor-icons/react";

type ChatRole = "user" | "assistant";
interface ChatMsg {
  id: string;
  role: ChatRole;
  content: string;
  ts: number;
}

interface ChatMeta {
  contextSummary?: string;
  model?: string;
  tokensIn?: number | null;
  tokensOut?: number | null;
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
  const [meta, setMeta] = useState<ChatMeta>({});
  const router = useRouter();

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Reset state when project changes.
  useEffect(() => {
    if (route.projectId && route.projectId !== pendingProjectId) {
      setPendingProjectId(route.projectId);
      setMessages([]);
      setError(null);
      setMeta({});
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
        setMeta({
          contextSummary: resp.context_summary,
          model: resp.model,
          tokensIn: resp.tokens_in,
          tokensOut: resp.tokens_out,
        });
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
                className="text-[13px] font-semibold"
                style={{ color: "var(--t-text)" }}
              >
                Super Galacha
              </div>
              <div
                className="text-[10px] truncate"
                style={{ color: "var(--t-text-faint)" }}
              >
                {route.page === "unknown"
                  ? "open a project page for context"
                  : `context: ${route.page}${route.bucketFingerprint ? ` · bucket ${route.bucketFingerprint.slice(0, 8)}` : ""}${route.sessionId ? ` · session ${route.sessionId.slice(0, 8)}` : ""}`}
              </div>
            </div>
            {messages.length > 0 && (
              <button
                onClick={() => {
                  setMessages([]);
                  setError(null);
                  setMeta({});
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
              <MessageBubble
                key={m.id}
                msg={m}
                projectId={route.projectId}
                router={router}
              />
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
// References — parsed from [[bucket:fp]] / [[session:id]] markers
// ─────────────────────────────────────────────
interface Ref {
  kind: "bucket" | "session";
  id: string;
  short: string;
}

const REF_REGEX = /\[\[(bucket|session):([a-f0-9\-]+)\]\]/gi;

function parseRefs(text: string): Ref[] {
  const seen = new Set<string>();
  const out: Ref[] = [];
  let m: RegExpExecArray | null;
  REF_REGEX.lastIndex = 0;
  while ((m = REF_REGEX.exec(text)) !== null) {
    const kind = m[1].toLowerCase() as "bucket" | "session";
    const id = m[2];
    const key = `${kind}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, id, short: id.length > 10 ? id.slice(0, 8) : id });
  }
  return out;
}

// ─────────────────────────────────────────────
// Message bubble
// ─────────────────────────────────────────────
type RouterLike = { push: (href: string) => void };

function MessageBubble({
  msg,
  projectId,
  router,
}: {
  msg: ChatMsg;
  projectId: string | null;
  router: RouterLike;
}) {
  const isUser = msg.role === "user";
  const refs = !isUser ? parseRefs(msg.content) : [];

  function openRef(r: Ref) {
    if (!projectId) return;
    if (r.kind === "bucket") {
      router.push(`/projects/${projectId}/intelligence/buckets/${r.id}`);
    } else {
      // Landing on a session from a chat citation should drop the user
      // straight into the replay — no extra click.
      router.push(`/sessions/${r.id}?autoplay=1&from=chat`);
    }
  }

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
      <div className={`${isUser ? "items-end" : "items-start"} max-w-[85%]`}>
        <div
          className="rounded-xl px-3 py-2 text-[12px] leading-relaxed whitespace-pre-wrap break-words"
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
          {renderMarkdownLite(msg.content, (r) => openRef(r))}

          {/* Sources — inside the bubble, separated by a hairline */}
          {!isUser && refs.length > 0 && (
            <div
              className="flex flex-wrap gap-1 mt-2 pt-2"
              style={{ borderTop: "1px solid var(--t-panel-border)" }}
            >
              <span
                className="text-[9px] uppercase tracking-wider mr-0.5 self-center"
                style={{ color: "var(--t-text-faint)" }}
              >
                sources
              </span>
              {refs.map((r) => (
                <button
                  key={`${r.kind}-${r.id}`}
                  onClick={() => openRef(r)}
                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded transition-colors"
                  style={{
                    color: "var(--t-glow)",
                    border: "1px solid rgba(167,139,250,0.3)",
                    backgroundColor: "rgba(167,139,250,0.08)",
                  }}
                  title={`Open ${r.kind} ${r.id}`}
                >
                  {r.kind === "bucket" ? (
                    <Stack weight="duotone" size={9} />
                  ) : (
                    <Play weight="duotone" size={9} />
                  )}
                  {r.kind === "bucket" ? "bucket" : "session"} · {r.short}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Minimal markdown renderer — bold, inline code, bullet lines, + ref chips.
function renderMarkdownLite(
  text: string,
  onRefClick: (r: Ref) => void,
): React.ReactNode {
  // Strip citation markers from the prose — we render them as inline pills.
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
        {renderInline(content, onRefClick)}
      </div>
    );
  });
}

function renderInline(text: string, onRefClick: (r: Ref) => void): React.ReactNode {
  // Order matters: refs first (longest marker), then code, then bold.
  const segments = text.split(
    /(\[\[(?:bucket|session):[a-f0-9\-]+\]\]|`[^`]+`|\*\*[^*]+\*\*)/gi,
  );

  return segments.map((seg, i) => {
    // Citation marker
    const refMatch = seg.match(/^\[\[(bucket|session):([a-f0-9\-]+)\]\]$/i);
    if (refMatch) {
      const r: Ref = {
        kind: refMatch[1].toLowerCase() as "bucket" | "session",
        id: refMatch[2],
        short: refMatch[2].length > 10 ? refMatch[2].slice(0, 8) : refMatch[2],
      };
      return (
        <button
          key={i}
          onClick={(e) => {
            e.preventDefault();
            onRefClick(r);
          }}
          className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded mx-0.5 align-baseline transition-colors"
          style={{
            color: "var(--t-glow)",
            border: "1px solid rgba(167,139,250,0.3)",
            backgroundColor: "rgba(167,139,250,0.08)",
            fontSize: "10px",
            fontFamily: "ui-monospace, Menlo, monospace",
          }}
        >
          {r.kind === "bucket" ? (
            <Stack weight="duotone" size={9} />
          ) : (
            <Play weight="duotone" size={9} />
          )}
          {r.short}
        </button>
      );
    }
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
// Empty state — what I know + prompt suggestions
// ─────────────────────────────────────────────
function EmptyState({
  route,
  onSuggest,
}: {
  route: RouteContext;
  onSuggest: (prompt: string) => void;
}) {
  const suggestions = getSuggestions(route);
  const sources = getKnownSources(route);

  return (
    <div className="flex flex-col items-center text-center py-2 gap-3">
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
          I read your dashboard live and can explain what&apos;s going on.
        </p>
      </div>

      {/* What I know — hydrated context sources */}
      {sources.length > 0 && (
        <div
          className="w-full rounded-xl p-3"
          style={{
            backgroundColor: "var(--t-well-bg)",
            border: "1px solid var(--t-panel-border)",
          }}
        >
          <div
            className="flex items-center gap-1.5 mb-2 text-[9px] uppercase tracking-wider"
            style={{ color: "var(--t-text-faint)" }}
          >
            <Eye weight="duotone" size={10} />
            I can see on this page
          </div>
          <div className="flex flex-wrap gap-1 justify-center">
            {sources.map((s) => (
              <span
                key={s}
                className="text-[10px] px-1.5 py-0.5 rounded"
                style={{
                  color: "var(--t-text)",
                  backgroundColor: "var(--t-panel-bg)",
                  border: "1px solid var(--t-panel-border)",
                }}
              >
                {s}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-1.5 w-full">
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

function getKnownSources(route: RouteContext): string[] {
  switch (route.page) {
    case "analytics":
      return [
        "30-day totals",
        "Top countries",
        "Device mix",
        "Top pages",
        "Top buckets",
        "Friction tags",
      ];
    case "intelligence":
      return [
        "Project totals",
        "Top 10 buckets",
        "LLM narratives",
        "Top friction tags",
      ];
    case "bucket":
      return [
        "Bucket details",
        "AI narrative",
        "Root cause hypothesis",
        "10 sample sessions",
      ];
    case "session":
      return [
        "Classifier output",
        "Feature vector",
        "URL trail",
        "API errors",
      ];
    case "project":
      return ["Project totals", "Top buckets", "Friction tags"];
    default:
      return [];
  }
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
