export interface SearchSection {
  heading: string;
  id: string;
}

export interface SearchEntry {
  title: string;
  path: string;
  description: string;
  keywords: string[];
  sections: SearchSection[];
}

export const searchIndex: SearchEntry[] = [
  // ── Start ─────────────────────────────────────────────────────────────
  {
    title: "Introduction",
    path: "/docs",
    description: "What Galacha is, how it works, how you install it.",
    keywords: ["intro", "overview", "what is", "logrocket", "session replay"],
    sections: [],
  },
  {
    title: "Quickstart",
    path: "/docs/quickstart",
    description: "Five minutes. Four steps. Zero to recorded session.",
    keywords: ["quickstart", "getting started", "install", "first session"],
    sections: [],
  },
  {
    title: "How it works",
    path: "/docs/concepts/architecture",
    description: "The four pieces of Galacha: SDK, API, storage, dashboard.",
    keywords: ["architecture", "how it works", "flow", "api", "storage", "overview"],
    sections: [],
  },

  // ── Install ───────────────────────────────────────────────────────────
  {
    title: "Web (CDN)",
    path: "/docs/platforms/web",
    description: "Install via <script> tag for plain HTML, Vite, Vue, Svelte.",
    keywords: ["web", "html", "cdn", "script tag", "vanilla", "vite", "vue", "svelte"],
    sections: [],
  },
  {
    title: "React / Next.js",
    path: "/docs/platforms/react",
    description: "Install @galacha/react for React, Next.js, Remix, CRA.",
    keywords: [
      "react",
      "next.js",
      "nextjs",
      "app router",
      "pages router",
      "vite",
      "cra",
      "remix",
      "@galacha/react",
      "GalachaProvider",
    ],
    sections: [],
  },
  {
    title: "React Native",
    path: "/docs/platforms/react-native",
    description: "Native screen capture, touch trails, Expo + bare RN.",
    keywords: [
      "react native",
      "rn",
      "expo",
      "android",
      "ios",
      "TouchCaptureView",
      "GalachaPrivate",
      "native",
      "screen capture",
    ],
    sections: [],
  },

  // ── Concepts ──────────────────────────────────────────────────────────
  {
    title: "Projects & keys",
    path: "/docs/concepts/projects",
    description: "What a project owns, the project key, env var conventions.",
    keywords: ["project", "project key", "apikey", "env var", "rotation"],
    sections: [],
  },
  {
    title: "Sessions",
    path: "/docs/concepts/sessions",
    description: "Session lifecycle, timeouts, session ID, session vs visitor.",
    keywords: ["session", "session id", "timeout", "lifecycle", "idle"],
    sections: [],
  },
  {
    title: "Visitors",
    path: "/docs/concepts/visitors",
    description: "Persistent visitor ID, anonymous capture, visitor vs user.",
    keywords: ["visitor", "visitor id", "anonymous", "localStorage"],
    sections: [],
  },
  {
    title: "Identifiers",
    path: "/docs/concepts/identifiers",
    description: "How to pick and pass a user identifier to identify().",
    keywords: ["identifier", "user id", "identify", "login", "auth"],
    sections: [],
  },
  {
    title: "Traits",
    path: "/docs/concepts/traits",
    description: "Optional user traits (email, plan, role) for filtering.",
    keywords: ["traits", "properties", "email", "plan", "filter"],
    sections: [],
  },
  {
    title: "Events & buffering",
    path: "/docs/concepts/events",
    description: "Event types, buffering, flushing, ordering, manual flush.",
    keywords: ["events", "buffer", "flush", "ordering", "batch", "payload"],
    sections: [],
  },

  // ── Capture features ──────────────────────────────────────────────────
  {
    title: "Screen replay",
    path: "/docs/features/replay",
    description: "DOM snapshots on web, native frames on RN.",
    keywords: ["replay", "screen", "rrweb", "dom", "frames", "fps"],
    sections: [],
  },
  {
    title: "Clicks & taps",
    path: "/docs/features/clicks",
    description: "Clicks on web, taps on RN, rage click detection.",
    keywords: ["click", "tap", "rage click", "mouse"],
    sections: [],
  },
  {
    title: "Touch trails",
    path: "/docs/features/touches",
    description: "30Hz native move events replayed as fading strokes on Android.",
    keywords: ["touch", "swipe", "trail", "gesture", "android", "30hz"],
    sections: [],
  },
  {
    title: "Network requests",
    path: "/docs/features/network",
    description: "Fetch + XHR capture with timing, status, headers.",
    keywords: ["network", "fetch", "xhr", "http", "api", "headers", "exclude"],
    sections: [],
  },
  {
    title: "Console logs",
    path: "/docs/features/console",
    description: "console.log/warn/error piped into the replay timeline.",
    keywords: ["console", "log", "warn", "error", "debug"],
    sections: [],
  },
  {
    title: "Errors",
    path: "/docs/features/errors",
    description: "Unhandled exceptions anchored to the replay frame.",
    keywords: ["error", "exception", "crash", "stack trace", "unhandled"],
    sections: [],
  },
  {
    title: "Navigation",
    path: "/docs/features/navigation",
    description: "URL changes captured via history API + route markers.",
    keywords: ["navigation", "route", "url", "pushState", "router"],
    sections: [],
  },

  // ── Privacy ───────────────────────────────────────────────────────────
  {
    title: "Privacy overview",
    path: "/docs/features/privacy",
    description: "Strict defaults. How masking and blocking work.",
    keywords: ["privacy", "masking", "gdpr", "compliance"],
    sections: [],
  },
  {
    title: "Masking inputs",
    path: "/docs/privacy/mask-inputs",
    description: "How input values are masked, how to unmask, password fields.",
    keywords: [
      "mask",
      "maskInputs",
      "maskTextInputs",
      "input",
      "password",
      "textarea",
    ],
    sections: [],
  },
  {
    title: "PrivateBlock",
    path: "/docs/privacy/private-block",
    description: "Wrap a subtree to mask or block it in the replay.",
    keywords: [
      "PrivateBlock",
      "GalachaPrivate",
      "private",
      "block",
      "subtree",
      "credit card",
    ],
    sections: [],
  },
  {
    title: "Full privacy mode",
    path: "/docs/privacy/full-mode",
    description: "Temporarily mask every frame on React Native.",
    keywords: ["setPrivacyMode", "full privacy", "rn", "checkout", "sensitive"],
    sections: [],
  },
  {
    title: "Data residency",
    path: "/docs/privacy/residency",
    description: "Where data is stored, how to pin a region, encryption.",
    keywords: ["residency", "region", "storage", "encryption", "gdpr", "compliance"],
    sections: [],
  },
  {
    title: "Deleting user data",
    path: "/docs/privacy/delete",
    description: "Right-to-erasure flows, bulk deletion, project deletion.",
    keywords: ["delete", "erasure", "gdpr", "wipe", "right to be forgotten"],
    sections: [],
  },

  // ── React API ─────────────────────────────────────────────────────────
  {
    title: "GalachaProvider",
    path: "/docs/react/provider",
    description: "The React context provider. Props, mounting, env vars.",
    keywords: [
      "GalachaProvider",
      "provider",
      "react",
      "context",
      "mount",
      "app router",
    ],
    sections: [],
  },
  {
    title: "useGalacha",
    path: "/docs/react/use-galacha",
    description: "Imperative hook returning ready state + identify/stop.",
    keywords: ["useGalacha", "hook", "ready", "sessionId", "visitorId"],
    sections: [],
  },
  {
    title: "useIdentify",
    path: "/docs/react/use-identify",
    description: "Declarative hook that calls identify() on user change.",
    keywords: ["useIdentify", "identify", "user", "traits", "declarative"],
    sections: [],
  },
  {
    title: "PrivateBlock (React)",
    path: "/docs/react/private-block",
    description: "Component to mark a subtree as private.",
    keywords: [
      "PrivateBlock",
      "private",
      "mask",
      "block",
      "subtree",
      "credit card",
    ],
    sections: [],
  },

  // ── Reference ─────────────────────────────────────────────────────────
  {
    title: "Configuration reference",
    path: "/docs/api",
    description: "Every option the SDK accepts, web and React Native.",
    keywords: [
      "config",
      "configuration",
      "options",
      "api",
      "reference",
      "projectKey",
      "apiUrl",
      "flushIntervalMs",
    ],
    sections: [],
  },
  {
    title: "Troubleshooting",
    path: "/docs/troubleshooting",
    description: "No events, anonymous visitors, CSP, intermittent capture.",
    keywords: [
      "troubleshooting",
      "debug",
      "404",
      "cors",
      "csp",
      "not working",
      "no events",
    ],
    sections: [],
  },
  {
    title: "Changelog",
    path: "/docs/changelog",
    description: "Released versions, dates, and changes per package.",
    keywords: ["changelog", "release", "version", "history"],
    sections: [],
  },
];

export function searchDocs(query: string): SearchEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return searchIndex;
  const tokens = q.split(/\s+/);

  return searchIndex
    .map((entry) => {
      const haystack = [
        entry.title,
        entry.description,
        ...entry.keywords,
        ...entry.sections.map((s) => s.heading),
      ]
        .join(" ")
        .toLowerCase();

      let score = 0;
      for (const token of tokens) {
        if (!haystack.includes(token)) return { entry, score: -1 };
        if (entry.title.toLowerCase().includes(token)) score += 4;
        else if (entry.keywords.some((k) => k.includes(token))) score += 2;
        else score += 1;
      }
      return { entry, score };
    })
    .filter((r) => r.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.entry);
}
