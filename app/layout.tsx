import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { type CSSProperties, Suspense } from "react";
import { AppDialogHost } from "@/components/common/app-dialog-host";
import { PlatformBridge } from "@/components/common/platform-bridge";
import { PwaHost } from "@/components/common/pwa-host";
import { SuiteCommandBarHost } from "@/components/common/suite-command-bar-host";
import { SWRProvider } from "@/components/common/swr-provider";
import { ThemePreferenceSync } from "@/components/common/theme-preference-sync";
import { GlobalMusicPlayerBar } from "@/components/music/global-music-player-bar";
import { MusicPlayerProvider } from "@/components/music/music-player-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { resolveCanonicalOrigin } from "@/lib/seo/canonical-origin";

import "./globals.css";
import "@mdevs/ui/styles.css";
import { Toaster } from "sonner";

export const metadata: Metadata = {
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "mAI",
  },
  // Next.js 16 n'émet que `mobile-web-app-capable` pour `appleWebApp.capable` :
  // on ajoute explicitement la balise Apple historique pour iOS/iPadOS.
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  description:
    "mAI Web — Votre assistant d'intelligence artificielle tout-en-un.",
  icons: {
    apple: [
      {
        sizes: "180x180",
        type: "image/png",
        url: "/icons/apple-touch-icon.png",
      },
    ],
    icon: [
      { sizes: "192x192", type: "image/png", url: "/icons/icon-192.png" },
      { sizes: "512x512", type: "image/png", url: "/icons/icon-512.png" },
    ],
    shortcut: { type: "image/png", url: "/logo.png" },
  },
  // Plus jamais l'ancien backend Val Town : voir `lib/seo/canonical-origin.ts`.
  metadataBase: new URL(resolveCanonicalOrigin()),
  openGraph: {
    description:
      "mAI Web — Votre assistant d'intelligence artificielle tout-en-un.",
    images: [
      {
        alt: "mAI Web Logo",
        height: 512,
        url: "/logo.png",
        width: 512,
      },
    ],
    locale: "fr_FR",
    siteName: "mAI Web",
    title: "mAI Web",
    type: "website",
  },
  title: {
    default: "mAI Web",
    template: "%s | mAI Web",
  },
  twitter: {
    card: "summary",
    description:
      "mAI Web — Votre assistant d'intelligence artificielle tout-en-un.",
    images: ["/logo.png"],
    title: "mAI Web",
  },
};

export const viewport = {
  initialScale: 1,
  interactiveWidget: "resizes-visual",
  maximumScale: 5,
  viewportFit: "cover",
  width: "device-width",
};

const fontSans = Inter({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["300", "400", "500", "600", "700"],
});

const fontMono = JetBrains_Mono({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-mono",
});

/**
 * Script statique synchrone `/theme-init.js` chargé dans `<head>` :
 * - Autorisé par `script-src 'self'` sans nonce par requête ni `headers()` ;
 * - Exécuté AVANT le premier affichage (aucun FOUC sous PPR/streaming) ;
 * - Préserve la coquille statique de `RootLayout` (`cacheComponents: true`).
 */

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      className={`${fontSans.variable} ${fontMono.variable} font-sans`}
      lang="fr"
      style={{ "--font-inter": fontSans.style.fontFamily } as CSSProperties}
      suppressHydrationWarning
    >
      <head>
        <script src="/theme-init.js" />
      </head>
      <body className="antialiased md-root">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          disableTransitionOnChange
          enableSystem
          scriptProps={{ type: "application/json" }}
        >
          <TooltipProvider>
            <SWRProvider>
              <MusicPlayerProvider>
                <Suspense fallback={null}>
                  <PlatformBridge />
                </Suspense>
                <PwaHost />
                {/* Le thème est partagé par la suite : au montage, la préférence du
                    compte aligne next-themes (voir le composant pour le contrat). */}
                <ThemePreferenceSync />
                {children}
                <Suspense fallback={null}>
                  <GlobalMusicPlayerBar />
                </Suspense>
                <AppDialogHost />
                <Suspense fallback={null}>
                  <SuiteCommandBarHost />
                </Suspense>
                <Toaster
                  position="top-center"
                  theme="system"
                  toastOptions={{
                    className:
                      "!bg-card !text-foreground !border-border/50 !shadow-[var(--shadow-float)] font-sans text-sm",
                  }}
                />
              </MusicPlayerProvider>
            </SWRProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
