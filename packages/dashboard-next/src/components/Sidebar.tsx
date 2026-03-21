"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clearAuth, getUser } from "@/lib/auth";
import {
  LayoutDashboard,
  FolderOpen,
  Play,
  Settings,
  LogOut,
  Shield,
} from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import ThemeToggle from "@/components/ThemeToggle";

const navItems = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Projects", href: "/projects", icon: FolderOpen },
  { label: "Sessions", href: "/sessions", icon: Play },
  { label: "Settings", href: "/settings", icon: Settings },
  { label: "Admin", href: "/admin", icon: Shield },
];

export default function Sidebar() {
  const pathname = usePathname();
  const user = typeof window !== "undefined" ? getUser() : null;
  const initials = user?.name
    ? user.name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2)
    : user?.email
      ? user.email.slice(0, 2).toUpperCase()
      : "GL";
  const avatarUrl = user?.avatar_url;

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
          href="/dashboard"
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
            const isDashActive =
              item.href === "/dashboard" &&
              (pathname.startsWith("/projects") ||
                pathname.startsWith("/sessions"));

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
                <Icon className="w-[18px] h-[18px]" />
              </Link>
            );
          })}
        </nav>

        {/* Bottom */}
        <div className="flex flex-col items-center gap-2">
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
            <LogOut className="w-[18px] h-[18px]" />
          </button>

          <Avatar className="w-8 h-8">
            {avatarUrl && (
              <AvatarImage src={avatarUrl} alt={user?.name || "avatar"} />
            )}
            <AvatarFallback
              className="text-[10px] font-medium"
              style={{ backgroundColor: "var(--t-well-bg)", color: "var(--t-text-muted)" }}
            >
              {initials}
            </AvatarFallback>
          </Avatar>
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
              <Icon className="w-5 h-5" style={isActive ? { color: "#fff" } : undefined} />
              <span
                className="text-[9px] font-medium"
                style={isActive ? { color: "#fff" } : { color: "var(--t-text-faint)" }}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
        <ThemeToggle />
      </nav>
    </>
  );
}
