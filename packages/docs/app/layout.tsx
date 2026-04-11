import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import WhatsAppFab from "@/components/WhatsAppFab";

// Geist . Vercel's sans + mono. The de-facto docs font in 2025.
// Clean, neutral, tabular numerics, great legibility at small sizes.
const sans = Geist({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});
const mono = Geist_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Galacha Docs",
  description: "Session replay SDK for web and React Native. Install, configure, ship.",
  metadataBase: new URL("https://docs.galacha.me"),
  icons: { icon: "/logo.png" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="antialiased">
        {children}
        <WhatsAppFab />
      </body>
    </html>
  );
}
