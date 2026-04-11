"use client";

import { useEffect, useState } from "react";
import { getUser } from "@/lib/auth";
import { MagnifyingGlass } from "@phosphor-icons/react";

export default function DashboardHeader() {
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  useEffect(() => {
    const user = getUser();
    if (user?.name) {
      setName(user.name);
    } else if (user?.email) {
      setName(user.email.split("@")[0]);
    }
    if (user?.avatar_url) {
      setAvatarUrl(user.avatar_url);
    }
  }, []);

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 md:mb-8 gap-3 shrink-0">
      <div className="flex items-center gap-3.5">
        {/* Avatar */}
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={name}
            className="w-11 h-11 rounded-full object-cover shrink-0"
            style={{ border: "2px solid var(--t-glow)", boxShadow: "0 0 12px rgba(167,139,250,0.2)" }}
          />
        ) : (
          <div
            className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 text-[15px] font-bold"
            style={{
              background: "linear-gradient(135deg, var(--t-gradient-from), var(--t-gradient-to))",
              color: "#fff",
              boxShadow: "0 0 12px rgba(167,139,250,0.2)",
            }}
          >
            {(name || "D").charAt(0).toUpperCase()}
          </div>
        )}
        <div>
          <h1 className="text-[18px] md:text-[22px] font-semibold tracking-tight" style={{ fontFamily: "Montserrat", color: "var(--t-text)" }}>
            Welcome, <span style={{ color: "var(--t-glow)" }}>{name || "Developer"}</span>
          </h1>
          <p className="text-[12px] md:text-[13px] mt-0.5" style={{ color: "var(--t-text-muted)" }}>
            Here&apos;s your session overview.
          </p>
        </div>
      </div>

      <div className="hidden sm:flex items-center gap-3">
        <div
          className="flex items-center gap-2 rounded-lg px-3 py-2 w-[200px] lg:w-[240px]"
          style={{ backgroundColor: "var(--t-well-bg)", border: "1px solid var(--t-surface-3)" }}
        >
          <MagnifyingGlass weight="duotone" size={16} style={{ color: "var(--t-text-faint)" }} />
          <input
            type="text"
            placeholder="Search sessions..."
            className="bg-transparent border-none outline-none text-[13px] w-full"
            style={{ color: "var(--t-text)" }}
          />
        </div>
      </div>
    </div>
  );
}
