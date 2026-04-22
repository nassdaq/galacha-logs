import type { Metadata } from "next";
import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme";

export const metadata: Metadata = {
  title: "Galacha Logs — Session Replay",
  description: "See what your users see. Session replay for developers. Drop two lines of code, watch every click, scroll, and error.",
  metadataBase: new URL("https://galacha.me"),
  openGraph: {
    title: "Galacha Logs — Session Replay",
    description: "See what your users see. Session replay for developers.",
    url: "https://galacha.me",
    siteName: "Galacha Logs",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Galacha Logs — Session Replay",
    description: "See what your users see. Session replay for developers.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="dns-prefetch" href="https://api.galacha.me" />
        <link rel="preconnect" href="https://api.galacha.me" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&family=Roboto:wght@300;400;500;700&family=Roboto+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
        {/* Prevent flash of wrong theme */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('galacha-theme');if(t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme:dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})()`,
          }}
        />
        {/* Velkor Africa — affiliate tracking. Site ID is public. */}
        <script
          async
          src="https://api.sarufiy.site/v1/velkor.js"
          data-site-id="vk_pub_pozK4uqBfKj7iVw8eCmvHw"
          data-events-endpoint="https://api.sarufiy.site/v1/events"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `window.velkor = window.velkor || function(){(velkor.q = velkor.q || []).push(arguments)}; window.velkor('init');`,
          }}
        />
      </head>
      <body className="min-h-screen antialiased" style={{ backgroundColor: "var(--t-surface-0)", color: "var(--t-text)" }}>
        <ThemeProvider>
          <TooltipProvider>
            {children}
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
