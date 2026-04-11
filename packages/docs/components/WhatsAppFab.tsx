"use client";

import { WhatsappLogo } from "@phosphor-icons/react";

const HREF =
  "https://wa.me/255745744936?text=" +
  encodeURIComponent("wanna talk about galacha");

export default function WhatsAppFab() {
  return (
    <a
      href={HREF}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Talk to us on WhatsApp"
      className="group fixed z-40 right-5 bottom-5 md:right-6 md:bottom-6 flex items-center gap-2 h-11 rounded-full shadow-[0_12px_40px_rgba(137,82,241,0.35)] cursor-pointer transition-all hover:shadow-[0_16px_48px_rgba(137,82,241,0.5)] hover:scale-[1.02]"
      style={{
        background: "linear-gradient(135deg, #8952f1, #6c2dff)",
      }}
    >
      <span className="flex items-center justify-center w-11 h-11 rounded-full">
        <WhatsappLogo size={22} weight="duotone" className="text-white" />
      </span>
      <span className="hidden md:inline-block pr-5 text-[12px] font-semibold tracking-[0.04em] text-white uppercase">
        Talk to us
      </span>
    </a>
  );
}
