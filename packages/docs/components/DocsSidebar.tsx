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
    ],
  },
  {
    title: "Install",
    items: [
      { title: "Web", href: "/docs/platforms/web" },
      { title: "React Native", href: "/docs/platforms/react-native" },
    ],
  },
  {
    title: "Guides",
    items: [
      { title: "Touch trails", href: "/docs/features/touches" },
      { title: "Errors", href: "/docs/features/errors" },
      { title: "Privacy", href: "/docs/features/privacy" },
    ],
  },
  {
    title: "Reference",
    items: [{ title: "Configuration", href: "/docs/api" }],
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
