/**
 * Search index for the Galacha docs.
 *
 * Hand-built because we only have a handful of pages, a fancy MDX-scan
 * pipeline would be overkill. Add a new page here when you publish one.
 *
 * The dialog does fuzzy substring matching over title + description +
 * keywords + headings, and surfaces sectionPath as a sub-entry so users
 * can jump straight to a heading.
 */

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
  {
    title: "Introduction",
    path: "/docs",
    description: "What Galacha is, how it works, and how you install it.",
    keywords: ["intro", "overview", "what is", "logrocket", "session replay", "architecture"],
    sections: [
      { heading: "What gets captured", id: "what-gets-captured" },
      { heading: "How it fits together", id: "how-it-fits-together" },
      { heading: "How you install it", id: "how-you-install-it" },
      { heading: "What Galacha is not", id: "what-galacha-is-not" },
      { heading: "Pricing", id: "pricing-in-plain-words" },
    ],
  },
  {
    title: "Quickstart",
    path: "/docs/quickstart",
    description: "Five minutes. Four steps. From zero to a recorded session.",
    keywords: ["quickstart", "getting started", "five minutes", "install", "first session"],
    sections: [
      { heading: "1. Create a project", id: "1-create-a-project" },
      { heading: "2. Install", id: "2-install" },
      { heading: "3. Initialize", id: "3-initialize" },
      { heading: "4. Watch the replay", id: "4-watch-the-replay" },
    ],
  },
  {
    title: "Web",
    path: "/docs/platforms/web",
    description: "@galacha/react for React + Next.js, or a <script> tag for plain HTML / Vite / Vue / Svelte.",
    keywords: [
      "web",
      "html",
      "@galacha/react",
      "galacha react",
      "npm package",
      "next.js",
      "nextjs",
      "nextjs app router",
      "next.js pages router",
      "vite",
      "react",
      "useGalacha",
      "useIdentify",
      "GalachaProvider",
      "PrivateBlock",
      "vue",
      "svelte",
      "sveltekit",
      "cdn",
      "script tag",
      "projectKey",
      "window.Galacha",
    ],
    sections: [
      { heading: "Install . CDN script tag", id: "install-cdn-script-tag" },
      { heading: "Install . @galacha/react", id: "install-galacha-react-npm" },
      { heading: "Copy-paste by framework", id: "copy-paste-by-framework" },
      { heading: "@galacha/react API", id: "galacha-react-api" },
      { heading: "After init", id: "after-init-identify-stop-plain-script-users" },
      { heading: "Route changes", id: "route-changes" },
      { heading: "Common pitfalls", id: "common-pitfalls" },
    ],
  },
  {
    title: "React Native",
    path: "/docs/platforms/react-native",
    description: "Native screen capture, touch trails, session resumption. Expo + bare RN.",
    keywords: [
      "react native",
      "rn",
      "expo",
      "android",
      "ios",
      "kotlin",
      "swift",
      "TouchCaptureView",
      "GalachaPrivate",
      "native",
      "frame",
      "screen capture",
    ],
    sections: [
      { heading: "Install", id: "install" },
      { heading: "Rebuild the native binary", id: "rebuild-the-native-binary" },
      { heading: "Initialize", id: "initialize" },
      { heading: "Identify the user", id: "identify-the-user" },
      { heading: "Capture tuning", id: "capture-tuning" },
      { heading: "Privacy . mask specific views", id: "privacy-mask-specific-views" },
      { heading: "Privacy . full mode", id: "privacy-full-mode" },
      { heading: "Touch trails", id: "touch-trails-android-v080" },
      { heading: "Custom events", id: "custom-events" },
      { heading: "Common pitfalls", id: "common-pitfalls" },
    ],
  },
  {
    title: "Touch trails",
    path: "/docs/features/touches",
    description: "30Hz native move events on Android replayed as fading strokes with direction arrows.",
    keywords: ["touch", "swipe", "trail", "gesture", "ACTION_MOVE", "android", "30hz"],
    sections: [
      { heading: "How it works", id: "how-it-works" },
      { heading: "What you see in the replay", id: "what-you-see-in-the-replay" },
      { heading: "Classification", id: "classification" },
      { heading: "Turning it off", id: "turning-it-off" },
      { heading: "Event size impact", id: "event-size-impact" },
    ],
  },
  {
    title: "Errors",
    path: "/docs/features/errors",
    description: "Unhandled exceptions tied to the exact replay frame where they happened.",
    keywords: [
      "error",
      "exception",
      "crash",
      "stack trace",
      "onerror",
      "unhandledrejection",
      "captureError",
    ],
    sections: [
      { heading: "What's captured automatically", id: "whats-captured-automatically" },
      { heading: "Adding context to caught errors", id: "adding-context-to-caught-errors-react-native-only" },
      { heading: "Where errors show up", id: "where-errors-show-up-in-the-dashboard" },
      { heading: "Source maps", id: "source-maps" },
    ],
  },
  {
    title: "Privacy",
    path: "/docs/features/privacy",
    description: "Strict defaults. Password fields never captured. Opt in to less privacy, not more.",
    keywords: [
      "privacy",
      "masking",
      "mask",
      "maskInputs",
      "maskTextInputs",
      "GalachaPrivate",
      "setPrivacyMode",
      "gdpr",
      "data deletion",
      "data residency",
    ],
    sections: [
      { heading: "What's always masked", id: "whats-always-masked-by-default" },
      { heading: "Web . unmask all inputs", id: "web-unmask-all-inputs-globally" },
      { heading: "React Native . wrap private views", id: "react-native-wrap-private-views" },
      { heading: "React Native . full privacy mode", id: "react-native-full-privacy-mode" },
      { heading: "What Galacha never captures", id: "what-galacha-never-captures" },
      { heading: "Data residency", id: "data-residency" },
      { heading: "Deleting user data", id: "deleting-user-data" },
    ],
  },
  {
    title: "Configuration reference",
    path: "/docs/api",
    description: "Every option the SDK actually accepts. Split by web and React Native.",
    keywords: [
      "config",
      "configuration",
      "options",
      "api",
      "reference",
      "projectKey",
      "apiUrl",
      "sampleRate",
      "captureNetwork",
      "captureErrors",
      "captureConsole",
      "maskInputs",
      "flushIntervalMs",
      "sessionTimeoutMs",
      "screenCaptureFps",
      "env var",
    ],
    sections: [
      { heading: "Web core", id: "core" },
      { heading: "Web capture toggles", id: "capture-toggles" },
      { heading: "Web privacy", id: "privacy" },
      { heading: "Web buffering", id: "buffering" },
      { heading: "Web sampling (rrweb)", id: "sampling-rrweb" },
      { heading: "Web methods", id: "methods-web" },
      { heading: "React Native core", id: "core-1" },
      { heading: "React Native capture toggles", id: "capture-toggles-1" },
      { heading: "React Native privacy", id: "privacy-1" },
      { heading: "React Native screen capture tuning", id: "screen-capture-tuning" },
      { heading: "React Native buffering", id: "buffering-1" },
      { heading: "React Native methods", id: "methods-react-native" },
      { heading: "Env var conventions", id: "env-var-conventions" },
    ],
  },
];

/** Simple fuzzy-ish matcher: substring matching on a lowercased haystack. */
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

      // Score: how many tokens land in the haystack, weighted by title match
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
