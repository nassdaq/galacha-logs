"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
  title: string;
  href: string;
  kind?: "page";
}
interface NavGroup {
  title: string;
  items: NavItem[];
}

const nav: NavGroup[] = [
  {
    title: "Start",
    items: [
      { title: "Introduction", href: "/docs" },
      { title: "Quickstart", href: "/docs/quickstart" },
      { title: "How it works", href: "/docs/concepts/architecture" },
    ],
  },
  {
    title: "Install",
    items: [
      { title: "Web (CDN)", href: "/docs/platforms/web" },
      { title: "React / Next.js", href: "/docs/platforms/react" },
      { title: "React Native", href: "/docs/platforms/react-native" },
    ],
  },
  {
    title: "Concepts",
    items: [
      { title: "Projects & keys", href: "/docs/concepts/projects" },
      { title: "Sessions", href: "/docs/concepts/sessions" },
      { title: "Visitors", href: "/docs/concepts/visitors" },
      { title: "Identifiers", href: "/docs/concepts/identifiers" },
      { title: "Traits", href: "/docs/concepts/traits" },
      { title: "Events & buffering", href: "/docs/concepts/events" },
    ],
  },
  {
    title: "Capture",
    items: [
      { title: "Screen replay", href: "/docs/features/replay" },
      { title: "Clicks & taps", href: "/docs/features/clicks" },
      { title: "Touch trails", href: "/docs/features/touches" },
      { title: "Network requests", href: "/docs/features/network" },
      { title: "Console logs", href: "/docs/features/console" },
      { title: "Errors", href: "/docs/features/errors" },
      { title: "Navigation", href: "/docs/features/navigation" },
    ],
  },
  {
    title: "Privacy",
    items: [
      { title: "Overview", href: "/docs/features/privacy" },
      { title: "Masking inputs", href: "/docs/privacy/mask-inputs" },
      { title: "PrivateBlock", href: "/docs/privacy/private-block" },
      { title: "Full privacy mode", href: "/docs/privacy/full-mode" },
      { title: "Data residency", href: "/docs/privacy/residency" },
      { title: "Deleting user data", href: "/docs/privacy/delete" },
    ],
  },
  {
    title: "React API",
    items: [
      { title: "GalachaProvider", href: "/docs/react/provider" },
      { title: "useGalacha", href: "/docs/react/use-galacha" },
      { title: "useIdentify", href: "/docs/react/use-identify" },
      { title: "PrivateBlock", href: "/docs/react/private-block" },
    ],
  },
  {
    title: "Reference",
    items: [
      { title: "Configuration", href: "/docs/api" },
      { title: "Troubleshooting", href: "/docs/troubleshooting" },
      { title: "Changelog", href: "/docs/changelog" },
    ],
  },
];

export default function DocsSidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden lg:block w-60 shrink-0 sticky top-[56px] self-start h-[calc(100vh-56px)] overflow-y-auto py-10 pr-4">
      <nav className="space-y-7">
        {nav.map((group, gi) => (
          <div key={group.title}>
            {/* Group title with index marker for that unique feel */}
            <div className="flex items-baseline gap-2 mb-3 px-3">
              <span className="text-[10px] font-mono text-brand/50 tabular-nums">
                {String(gi + 1).padStart(2, "0")}
              </span>
              <h5 className="text-[11px] uppercase tracking-[0.12em] font-semibold text-white/40">
                {group.title}
              </h5>
            </div>
            <ul className="space-y-px">
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`group relative flex items-center gap-2 px-3 py-1.5 rounded-md text-[13px] no-underline transition-all cursor-pointer ${
                        active
                          ? "text-white bg-white/[0.03]"
                          : "text-white/50 hover:text-white/85 hover:bg-white/[0.02]"
                      }`}
                    >
                      {/* Dot marker . unique to active item, pulses subtly */}
                      <span
                        className={`relative flex items-center justify-center w-1.5 h-1.5 rounded-full transition-all ${
                          active
                            ? "bg-brand"
                            : "bg-transparent border border-white/15 group-hover:border-white/30"
                        }`}
                      >
                        {active && (
                          <span className="absolute inset-0 rounded-full bg-brand animate-ping opacity-60" />
                        )}
                      </span>
                      <span className="relative">
                        {item.title}
                        {active && (
                          <span
                            className="absolute -left-1 -right-1 -bottom-0.5 h-px"
                            style={{
                              background: "linear-gradient(90deg, transparent, #8952f1, transparent)",
                            }}
                          />
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

      </nav>
    </aside>
  );
}
