import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Devanagari } from "next/font/google";
import React from "react";
import "./globals.css";
import { KaryaProviders } from "./providers";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari", "latin"],
  variable: "--font-devanagari",
  weight: ["400", "500", "600"],
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Karya",
    template: "%s · Karya",
  },
  description: "Minimalist hybrid productivity workspace for manual and agentic task management.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { readonly children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="light"
      data-density="comfortable"
      suppressHydrationWarning
      className={`${geistSans.variable} ${notoDevanagari.variable} ${geistMono.variable}`}
    >
      <body className="min-h-dvh overflow-x-hidden antialiased">
        <a
          href="#karya-main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-md focus:bg-[var(--bg-surface)] focus:px-3 focus:py-2 focus:text-[13px] focus:font-medium focus:text-[var(--fg-primary)] focus:shadow-[var(--elev-2)]"
        >
          Skip to main content
        </a>
        <KaryaProviders>{children}</KaryaProviders>
      </body>
    </html>
  );
}
