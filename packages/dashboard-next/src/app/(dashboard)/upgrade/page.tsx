"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { CreditsResponse } from "@/lib/types";
import { ArrowLeft } from "@phosphor-icons/react";
import BuySessionsCard from "@/components/BuySessionsCard";

const mono = { fontFamily: "Montserrat, system-ui, sans-serif" };

export default function UpgradePage() {
  const [credits, setCredits] = useState<CreditsResponse | null>(null);

  useEffect(() => {
    api.getCredits().then(setCredits).catch(() => {});
  }, []);

  return (
    <div className="animate-fade-in flex flex-col flex-1 min-h-0">
      <div className="mb-6 shrink-0 flex items-center gap-3">
        <Link href="/settings" className="w-8 h-8 rounded-lg flex items-center justify-center no-underline" style={{ backgroundColor: "var(--t-well-bg)" }}>
          <ArrowLeft weight="duotone" size={16} style={{ color: "var(--t-text-muted)" }} />
        </Link>
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight" style={{ ...mono, color: "var(--t-text)" }}>Buy Sessions</h1>
          <p className="text-[12px]" style={{ color: "var(--t-text-muted)" }}>
            {credits
              ? `${credits.remaining.toLocaleString()} / ${(credits.total ?? credits.credits).toLocaleString()} sessions remaining`
              : "Loading…"}
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto pb-6">
        <div className="max-w-md mx-auto rounded-2xl p-6" style={{ backgroundColor: "var(--t-panel-bg)", border: "1px solid var(--t-panel-border)" }}>
          <BuySessionsCard />
        </div>
      </div>
    </div>
  );
}
