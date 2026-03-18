import type { Metadata } from "next";
import "./globals.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme";

export const metadata: Metadata = {
  title: "Galacha Logs — ガ Session Replay",
  description: "See what your users see. Session replay for developers. Drop two lines of code, watch every click, scroll, and error.",
  icons: {
    icon: "/icon.svg",
  },
  openGraph: {
    title: "Galacha Logs — ガ Session Replay",
    description: "See what your users see. Session replay for developers.",
    url: "https://galacha.me",
    siteName: "Galacha Logs",
    images: [
      {
        url: "https://galacha.me/og.svg",
        width: 1200,
        height: 630,
        alt: "Galacha Logs — Session Replay",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Galacha Logs — ガ Session Replay",
    description: "See what your users see. Session replay for developers.",
    images: ["https://galacha.me/og.svg"],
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
