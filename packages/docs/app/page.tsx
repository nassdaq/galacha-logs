import Link from "next/link";
import TopNav from "@/components/TopNav";
import HeroDevice from "@/components/HeroDevice";
import {
  Rocket,
  GlobeHemisphereWest,
  DeviceMobile,
  CursorClick,
  WarningCircle,
  ShieldCheck,
  SlidersHorizontal,
  Gauge,
  CreditCard,
  ArrowRight,
} from "@phosphor-icons/react/dist/ssr";

interface CardDef {
  href: string;
  icon: React.ComponentType<{ size?: number; weight?: "duotone" | "regular" | "thin" | "light" | "fill" | "bold"; className?: string }>;
  title: string;
  desc: string;
}

const cards: CardDef[] = [
  {
    href: "/docs/quickstart",
    icon: Rocket,
    title: "Quickstart",
    desc: "Zero to recorded session in five minutes. Web and React Native.",
  },
  {
    href: "/docs/platforms/web",
    icon: GlobeHemisphereWest,
    title: "Install on web",
    desc: "Plain HTML, Next.js, Vite, Vue, Svelte . one CDN script, framework-agnostic.",
  },
  {
    href: "/docs/platforms/react-native",
    icon: DeviceMobile,
    title: "Install on React Native",
    desc: "Native screen capture, touch trails, session resumption. Expo + bare RN 0.76+.",
  },
  {
    href: "/docs/features/touches",
    icon: CursorClick,
    title: "Touch trails",
    desc: "30Hz native move events on Android, replayed as fading strokes with direction arrows.",
  },
  {
    href: "/docs/features/errors",
    icon: WarningCircle,
    title: "Error capture",
    desc: "Unhandled exceptions with stack trace, anchored to the exact replay frame.",
  },
  {
    href: "/docs/features/privacy",
    icon: ShieldCheck,
    title: "Privacy & masking",
    desc: "Strict defaults. Password fields are never captured. Opt in to less privacy, not more.",
  },
  {
    href: "/docs/api",
    icon: SlidersHorizontal,
    title: "Configuration",
    desc: "Every option, every callback, every environment variable you might need.",
  },
  {
    href: "/docs",
    icon: Gauge,
    title: "How it works",
    desc: "SDK buffers events in your app, ships them to our API, you watch the replay . think LogRocket for Tanzania-first stacks.",
  },
  {
    href: "https://galacha.me/upgrade",
    icon: CreditCard,
    title: "Credits",
    desc: "2,000 sessions free. Pay-as-you-go after that. Credits never expire.",
  },
];

interface FooterLink {
  label: string;
  href: string;
  external?: boolean;
}

function FooterColumn({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <div>
      <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-white/40 mb-3">
        {title}
      </div>
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={`${link.label}-${link.href}`}>
            {link.external || link.href.startsWith("http") || link.href.startsWith("mailto") ? (
              <a
                href={link.href}
                target={link.external ? "_blank" : undefined}
                rel={link.external ? "noopener noreferrer" : undefined}
                className="text-[12.5px] text-white/55 hover:text-white no-underline transition-colors"
              >
                {link.label}
              </a>
            ) : (
              <Link
                href={link.href}
                className="text-[12.5px] text-white/55 hover:text-white no-underline transition-colors"
              >
                {link.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-screen">
      <TopNav />

      {/* HERO . centered headline, device mockup below */}
      <section className="relative pt-[56px] overflow-hidden">
        {/* Deep radial wash behind the device */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 90% 60% at 50% 60%, rgba(137,82,241,0.22), transparent 70%)",
          }}
        />

        <div className="relative max-w-[960px] mx-auto px-4 sm:px-6 pt-16 md:pt-20 pb-14 md:pb-20 animate-fade-in">
          {/* Centered copy */}
          <div className="text-center max-w-[720px] mx-auto">
            <h1
              className="font-semibold tracking-[-0.03em] leading-[1.05] text-white mb-5"
              style={{ fontSize: "clamp(34px, 6.2vw, 64px)" }}
            >
              See every tap.
              <br />
              Replay every bug.
            </h1>
            <p className="text-[14px] md:text-[16px] text-white/55 leading-[1.65] max-w-[520px] mx-auto mb-8">
              Galacha records web and React Native sessions, then lets you
              scrub through them frame by frame. Errors, network calls, touch
              trails, all tied to the exact moment they happened.
            </p>

            {/* Gradient pill CTA */}
            <Link
              href="/docs/quickstart"
              className="inline-flex items-center gap-2 h-11 px-6 rounded-full text-[12px] font-semibold text-white uppercase tracking-[0.08em] no-underline shadow-[0_8px_30px_rgba(137,82,241,0.45)] hover:shadow-[0_12px_40px_rgba(137,82,241,0.6)] transition-shadow cursor-pointer"
              style={{ background: "linear-gradient(135deg, #8952f1 0%, #6c2dff 100%)" }}
            >
              Quick start
              <ArrowRight size={14} weight="bold" />
            </Link>
          </div>

          {/* Device mockup + floating glass cards */}
          <HeroDevice />
        </div>
      </section>

      {/* CARD GRID */}
      <section className="relative max-w-[960px] mx-auto px-4 sm:px-6 py-12 md:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px bg-ink-4 border border-ink-4 rounded-[14px] overflow-hidden">
          {cards.map((card, i) => {
            const Icon = card.icon;
            const external = card.href.startsWith("http");
            const CardInner = (
              <>
                <div className="w-7 h-7 mb-4 flex items-center justify-center text-white/55 group-hover:text-brand transition-colors">
                  <Icon size={22} weight="duotone" />
                </div>
                <h3 className="text-[14px] font-medium tracking-[-0.01em] text-white mb-2">
                  {card.title}
                </h3>
                <p className="text-[13px] text-white/50 leading-[1.6]">{card.desc}</p>
                <div
                  className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  style={{
                    background:
                      "radial-gradient(ellipse 80% 80% at 0% 0%, rgba(137,82,241,0.06), transparent 60%)",
                  }}
                />
                <ArrowRight
                  size={14}
                  weight="bold"
                  className="absolute top-6 right-6 text-white/20 group-hover:text-brand group-hover:translate-x-0.5 transition-all"
                />
              </>
            );
            const cls =
              "group relative block bg-ink-0 px-7 pt-7 pb-6 no-underline hover:bg-ink-2 transition-colors cursor-pointer animate-fade-in";
            const style = { animationDelay: `${0.05 + i * 0.04}s` } as React.CSSProperties;

            return external ? (
              <a key={card.href + i} href={card.href} className={cls} style={style} target="_blank" rel="noopener noreferrer">
                {CardInner}
              </a>
            ) : (
              <Link key={card.href} href={card.href} className={cls} style={style}>
                {CardInner}
              </Link>
            );
          })}
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-ink-4 mt-8">
        <div className="max-w-[960px] mx-auto px-6 py-12">
          {/* Top row: brand + link groups */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 md:gap-6 mb-10">
            {/* Brand + wordmark */}
            <div className="col-span-2 md:col-span-1">
              <div className="flex items-center gap-2.5 mb-3">
                <span
                  className="text-[32px] leading-none"
                  style={{
                    color: "#8952f1",
                    textShadow: "0 0 24px rgba(137,82,241,0.35)",
                    fontFamily:
                      "'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic', system-ui, sans-serif",
                  }}
                >
                  ガ
                </span>
                <span className="text-[17px] font-semibold text-white tracking-[-0.01em]">galacha</span>
              </div>
              <p className="text-[12px] text-white/45 leading-[1.6] max-w-[220px]">
                Session replay for web and React Native. Built in Dar es Salaam.
              </p>
            </div>

            <FooterColumn
              title="Product"
              links={[
                { label: "Dashboard", href: "https://galacha.me" },
                { label: "Buy sessions", href: "https://galacha.me/upgrade" },
                { label: "Login", href: "https://galacha.me/login" },
              ]}
            />

            <FooterColumn
              title="Docs"
              links={[
                { label: "Introduction", href: "/docs" },
                { label: "Quickstart", href: "/docs/quickstart" },
                { label: "Web", href: "/docs/platforms/web" },
                { label: "React Native", href: "/docs/platforms/react-native" },
                { label: "Configuration", href: "/docs/api" },
              ]}
            />

            <FooterColumn
              title="Talk"
              links={[
                {
                  label: "WhatsApp",
                  href:
                    "https://wa.me/255745744936?text=" +
                    encodeURIComponent("wanna talk about galacha"),
                  external: true,
                },
                { label: "kelvin@galacha.me", href: "mailto:kelvin@galacha.me" },
              ]}
            />
          </div>

          {/* Bottom strip */}
          <div className="pt-6 border-t border-white/[0.05] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] font-mono text-white/35">
            <span>© {new Date().getFullYear()} Galacha. All rights reserved.</span>
            <span>Made in Dar es Salaam, Tanzania.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
