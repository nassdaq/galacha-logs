"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clearAuth, getUser } from "@/lib/auth";
import {
  FolderOpen,
  Gear,
  SignOut,
  ShieldCheck,
  BookOpen,
} from "@phosphor-icons/react";
import ThemeToggle from "@/components/ThemeToggle";
import NotificationBell from "@/components/NotificationBell";
import { useMemo } from "react";

const ADMIN_ID = process.env.NEXT_PUBLIC_ADMIN_USER_ID || "b476dfe0-c6bd-42dc-95c8-098091a9daf2";

const baseNavItems = [
  { label: "Projects", href: "/projects", icon: FolderOpen },
  { label: "Settings", href: "/settings", icon: Gear },
];

export default function Sidebar() {
  const pathname = usePathname();
  const isAdmin = useMemo(() => {
    const user = getUser();
    return user?.user_id === ADMIN_ID;
  }, []);
  const navItems = isAdmin
    ? [...baseNavItems, { label: "Admin", href: "/admin", icon: ShieldCheck }]
    : baseNavItems;

  return (
    <>
      {/* ── Desktop sidebar (md+) ── */}
      <aside
        className="hidden md:flex w-[72px] flex-col items-center h-screen fixed left-0 top-0 py-5 z-50 transition-colors duration-200"
        style={{
          backgroundColor: "var(--sidebar)",
          borderRight: "1px solid var(--sidebar-border)",
        }}
      >
        {/* Logo */}
        <Link
          href="/projects"
          className="w-9 h-9 rounded-lg flex items-center justify-center mb-8 neon-glow-purple"
          style={{ background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }}
        >
          <span className="text-white font-bold text-sm" style={{ fontFamily: "Montserrat" }}>
            G
          </span>
        </Link>

        {/* Nav */}
        <nav className="flex-1 flex flex-col items-center gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href ||
              pathname.startsWith(item.href + "/");
            const isDashActive = false;

            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-150 ${
                  isActive || isDashActive
                    ? "text-white neon-glow-purple"
                    : ""
                }`}
                style={
                  isActive || isDashActive
                    ? { background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }
                    : { color: "var(--t-text-muted)" }
                }
                onMouseEnter={(e) => {
                  if (!(isActive || isDashActive)) {
                    e.currentTarget.style.color = "var(--t-glow)";
                    e.currentTarget.style.backgroundColor = "var(--t-well-bg)";
                  }
                }}
                onMouseLeave={(e) => {
                  if (!(isActive || isDashActive)) {
                    e.currentTarget.style.color = "var(--t-text-muted)";
                    e.currentTarget.style.backgroundColor = "transparent";
                  }
                }}
              >
                <Icon weight="duotone" size={18} />
              </Link>
            );
          })}
        </nav>

        {/* Bottom */}
        <div className="flex flex-col items-center gap-2">
          <a
            href="https://docs.galacha.me/"
            target="_blank"
            rel="noopener noreferrer"
            title="Docs"
            className="w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-150"
            style={{ color: "var(--t-text-muted)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = "var(--t-glow)";
              e.currentTarget.style.backgroundColor = "var(--t-well-bg)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = "var(--t-text-muted)";
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <BookOpen weight="duotone" size={18} />
          </a>
          <NotificationBell />
          <ThemeToggle />

          <button
            title="Sign out"
            onClick={() => {
              clearAuth();
              window.location.href = "/login";
            }}
            className="w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-150"
            style={{ color: "var(--t-text-muted)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = "#e53e3e";
              e.currentTarget.style.backgroundColor = "rgba(229, 62, 62, 0.1)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = "var(--t-text-muted)";
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <SignOut weight="duotone" size={18} />
          </button>

        </div>
      </aside>

      {/* ── Mobile bottom bar ── */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around px-2 py-2"
        style={{
          backgroundColor: "var(--sidebar)",
          borderTop: "1px solid var(--sidebar-border)",
        }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href ||
            pathname.startsWith(item.href + "/");

          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl transition-all"
              style={
                isActive
                  ? { background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))" }
                  : { color: "var(--t-text-muted)" }
              }
            >
              <Icon weight="duotone" size={20} style={isActive ? { color: "#fff" } : undefined} />
              <span
                className="text-[9px] font-medium"
                style={isActive ? { color: "#fff" } : { color: "var(--t-text-faint)" }}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
        <a
          href="https://docs.galacha.me/"
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl transition-all"
          style={{ color: "var(--t-text-muted)" }}
        >
          <BookOpen weight="duotone" size={20} />
          <span className="text-[9px] font-medium" style={{ color: "var(--t-text-faint)" }}>
            Docs
          </span>
        </a>
        <ThemeToggle />
      </nav>
    </>
  );
}
