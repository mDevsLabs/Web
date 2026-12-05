import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Suspense } from "react";
import { AppDialogHost } from "@/components/common/app-dialog-host";
import { PlatformBridge } from "@/components/common/platform-bridge";
import { SuiteCommandBarHost } from "@/components/common/suite-command-bar-host";
import { SWRProvider } from "@/components/common/swr-provider";
import { ThemePreferenceSync } from "@/components/common/theme-preference-sync";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";

import "./globals.css";
import "@mdevs/ui/styles.css";
import { Toaster } from "sonner";

export const metadata: Metadata = {
  description:
    "mAI Web — Votre assistant d'intelligence artificielle tout-en-un.",
  icons: {
    apple: [{ type: "image/png", url: "/logo.png" }],
    icon: [{ type: "image/png", url: "/logo.png" }],
    shortcut: { type: "image/png", url: "/logo.png" },
  },
  metadataBase: new URL("https://mai.val.run"),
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

const LIGHT_THEME_COLOR = "hsl(0 0% 100%)";
const DARK_THEME_COLOR = "hsl(240deg 10% 3.92%)";
const THEME_COLOR_SCRIPT = `\
(function() {
  var html = document.documentElement;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  function updateThemeColor() {
    var isDark = html.classList.contains('dark');
    meta.setAttribute('content', isDark ? '${DARK_THEME_COLOR}' : '${LIGHT_THEME_COLOR}');
  }
  var observer = new MutationObserver(updateThemeColor);
  observer.observe(html, { attributes: true, attributeFilter: ['class'] });
  updateThemeColor();
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      className={`${fontSans.variable} ${fontMono.variable} font-sans`}
      lang="fr"
      suppressHydrationWarning
    >
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: "Script inline bloquant indispensable pour synchroniser la theme-color et la classe de thème avant le premier rendu du DOM, éliminant tout clignotement ou FOUC (Flash of Unstyled Content)."
          dangerouslySetInnerHTML={{
            __html: THEME_COLOR_SCRIPT,
          }}
        />
      </head>
      <body className="antialiased md-root">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          disableTransitionOnChange
          enableSystem
        >
          <TooltipProvider>
            <SWRProvider>
              <Suspense fallback={null}>
                <PlatformBridge />
              </Suspense>
              {/* Le thème est partagé par la suite : au montage, la préférence du
                  compte aligne next-themes (voir le composant pour le contrat). */}
              <ThemePreferenceSync />
              {children}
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
            </SWRProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
