"use client";

import type { Session } from "@/lib/types";
import { parseUserAgent } from "@/lib/device";
import { Monitor, DeviceMobile, DeviceTablet, Globe } from "@phosphor-icons/react";
import { timezoneToCountry } from "@/lib/geo";

interface Props {
  sessions: Session[];
  loading?: boolean;
}

export default function DeviceBreakdown({ sessions, loading }: Props) {
  if (loading) {
    return (
      <div
        className="rounded-2xl p-5 h-full flex flex-col"
        style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
      >
        <div className="h-3.5 rounded w-24 mb-4 animate-pulse shrink-0" style={{ backgroundColor: "var(--t-skeleton)" }} />
        <div className="space-y-3 flex-1">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-4 rounded animate-pulse" style={{ backgroundColor: "var(--t-skeleton)" }} />
          ))}
        </div>
      </div>
    );
  }

  // Count devices
  const deviceCounts = { Desktop: 0, Mobile: 0, Tablet: 0, Unknown: 0 };
  const osCounts: Record<string, number> = {};
  const countryCounts: Record<string, { count: number; flag: string }> = {};

  for (const s of sessions) {
    const meta = s.metadata || {};
    const info = parseUserAgent(meta.userAgent as string | undefined);
    deviceCounts[info.device] = (deviceCounts[info.device] || 0) + 1;

    if (info.os !== "Unknown") {
      const osKey = info.os.replace(/\s\d+.*$/, ""); // "macOS 10.15" → "macOS"
      osCounts[osKey] = (osCounts[osKey] || 0) + 1;
    }

    // Country from GeoIP or timezone
    const geoCountry = meta.country as string | undefined;
    const geoCode = meta.countryCode as string | undefined;
    const tz = timezoneToCountry(meta.timezone as string | undefined);
    const countryKey = geoCode || tz?.code;
    const countryFlag = tz?.flag || "";
    if (countryKey) {
      if (!countryCounts[countryKey]) {
        countryCounts[countryKey] = { count: 0, flag: countryFlag };
      }
      countryCounts[countryKey].count++;
      // Override name if we have GeoIP
      if (geoCountry && !countryCounts[countryKey].flag) {
        countryCounts[countryKey].flag = "";
      }
    }
  }

  const total = sessions.length || 1;
  const topOs = Object.entries(osCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const topCountries = Object.entries(countryCounts).sort((a, b) => b[1].count - a[1].count).slice(0, 4);

  const deviceIcon = (type: string) => {
    if (type === "Desktop") return <Monitor weight="duotone" size={14} style={{ color: "#38a169" }} />;
    if (type === "Mobile") return <DeviceMobile weight="duotone" size={14} style={{ color: "var(--t-glow)" }} />;
    if (type === "Tablet") return <DeviceTablet weight="duotone" size={14} style={{ color: "#d69e2e" }} />;
    return null;
  };

  return (
    <div
      className="rounded-2xl p-5 h-full flex flex-col"
      style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}
    >
      {/* Static title */}
      <h3 className="text-[13px] font-medium uppercase tracking-wider mb-4 shrink-0" style={{ color: "var(--t-text-muted)" }}>
        Devices
      </h3>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto min-h-0 -mr-2 pr-2">
      {/* Device types */}
      <div className="space-y-2.5 mb-5">
        {(["Desktop", "Mobile", "Tablet"] as const)
          .filter((d) => deviceCounts[d] > 0)
          .map((type) => {
            const pct = Math.round((deviceCounts[type] / total) * 100);
            return (
              <div key={type} className="flex items-center gap-2.5">
                <div className="w-6 flex justify-center">{deviceIcon(type)}</div>
                <span className="text-[12px] w-14" style={{ color: "var(--t-text-secondary)" }}>{type}</span>
                <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "var(--t-well-bg)" }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: type === "Desktop" ? "#38a169" : type === "Mobile" ? "var(--t-glow)" : "#d69e2e",
                    }}
                  />
                </div>
                <span className="text-[11px] w-8 text-right" style={{ fontFamily: "Roboto Mono", color: "var(--t-text-faint)" }}>
                  {pct}%
                </span>
              </div>
            );
          })}
      </div>

      {/* Top OS */}
      {topOs.length > 0 && (
        <>
          <h4 className="text-[11px] font-medium uppercase tracking-wider mb-2.5" style={{ color: "var(--t-text-faint)" }}>
            Operating Systems
          </h4>
          <div className="space-y-1.5 mb-5">
            {topOs.map(([os, count]) => (
              <div key={os} className="flex items-center justify-between">
                <span className="text-[12px]" style={{ color: "var(--t-text-secondary)" }}>{os}</span>
                <span className="text-[11px]" style={{ fontFamily: "Roboto Mono", color: "var(--t-text-faint)" }}>
                  {count}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Top Countries */}
      {topCountries.length > 0 && (
        <>
          <h4 className="text-[11px] font-medium uppercase tracking-wider mb-2.5 flex items-center gap-1.5" style={{ color: "var(--t-text-faint)" }}>
            <Globe weight="duotone" size={12} /> Locations
          </h4>
          <div className="space-y-1.5">
            {topCountries.map(([code, { count, flag }]) => (
              <div key={code} className="flex items-center justify-between">
                <span className="text-[12px]" style={{ color: "var(--t-text-secondary)" }}>
                  {flag ? `${flag} ` : ""}{code}
                </span>
                <span className="text-[11px]" style={{ fontFamily: "Roboto Mono", color: "var(--t-text-faint)" }}>
                  {count}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      </div>
    </div>
  );
}
