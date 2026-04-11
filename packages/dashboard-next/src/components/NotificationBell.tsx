"use client";

import { useEffect, useState, useRef } from "react";
import { Bell } from "@phosphor-icons/react";
import { api } from "@/lib/api";

interface Notification {
  id: string;
  type: string;
  message: string;
  project_id: string | null;
  read: boolean;
  created_at: string;
}

function timeAgo(dateStr: string): string {
  const ms = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(ms / 60000);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (hrs < 24) return `${hrs}h`;
  return `${days}d`;
}

export default function NotificationBell() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = async () => {
    try {
      const data = await api.getNotifications();
      setNotifications(data.notifications);
      setUnread(data.unread);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 30000); // poll every 30s
    return () => clearInterval(iv);
  }, []);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleOpen = async () => {
    setOpen(!open);
    if (!open && unread > 0) {
      await api.markNotificationsRead();
      setUnread(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        onClick={handleOpen}
        className="w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-150 relative"
        style={{ color: unread > 0 ? "var(--t-glow)" : "var(--t-text-muted)" }}
        onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--t-well-bg)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; }}
        title="Notifications"
      >
        <Bell weight="duotone" size={18} />
        {unread > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 rounded-full flex items-center justify-center text-[9px] font-bold px-1"
            style={{ backgroundColor: "var(--t-glow)", color: "#fff" }}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute left-full ml-2 top-0 w-[280px] max-h-[320px] rounded-xl overflow-hidden shadow-xl z-50"
          style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
        >
          <div className="px-3 py-2.5" style={{ borderBottom: "1px solid var(--t-separator)" }}>
            <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: "var(--t-text-muted)" }}>
              Notifications
            </span>
          </div>
          <div className="overflow-y-auto max-h-[270px]">
            {notifications.length === 0 ? (
              <p className="text-[12px] text-center py-6" style={{ color: "var(--t-text-faint)" }}>
                No notifications yet
              </p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className="px-3 py-2.5 transition-colors"
                  style={{
                    borderBottom: "1px solid var(--t-separator)",
                    backgroundColor: n.read ? "transparent" : "rgba(139,92,246,0.04)",
                  }}
                >
                  <p className="text-[12px] leading-snug" style={{ color: "var(--t-text)" }}>
                    {n.message}
                  </p>
                  <p className="text-[10px] mt-0.5" style={{ color: "var(--t-text-faint)" }}>
                    {timeAgo(n.created_at)} ago
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
