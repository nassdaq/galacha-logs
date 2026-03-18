"use client";

import { useTheme } from "@/lib/theme";
import { Sun, Moon, Monitor } from "lucide-react";

export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  const cycle = () => {
    if (theme === "light") setTheme("dark");
    else if (theme === "dark") setTheme("system");
    else setTheme("light");
  };

  return (
    <button
      onClick={cycle}
      title={`Theme: ${theme}`}
      className="w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-150"
      style={{
        color: "var(--t-text-muted)",
        background: "transparent",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = "var(--t-hover)";
        e.currentTarget.style.color = "var(--t-glow)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = "transparent";
        e.currentTarget.style.color = "var(--t-text-muted)";
      }}
    >
      {theme === "light" && <Sun className="w-[18px] h-[18px]" />}
      {theme === "dark" && <Moon className="w-[18px] h-[18px]" />}
      {theme === "system" && <Monitor className="w-[18px] h-[18px]" />}
    </button>
  );
}
