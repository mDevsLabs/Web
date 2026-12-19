import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import "@mdevs/ui/styles.css";
import { ThemeProvider } from "@mdevs/ui/primitives/theme-provider";
import { Navbar } from "@/components/navbar";
import { BackToTop } from "@/components/back-to-top";
import { StatusWidget } from "@/components/status-widget";
import { AuthProvider } from "@/components/auth-provider";
import { OnboardingProvider } from "@/components/onboarding/onboarding-provider";
import { ToastProvider, CookieBanner } from "@/components/ui/index";
import { MotionProvider } from "@/components/motion-provider";
import { getChangelogs } from "@/lib/changelog";
import { getNewsArticles } from "@/lib/news";
import { SiteFooter } from "@/components/footer";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "mAI - Just build",
    template: "%s | mAI - Just build",
  },
  description:
    "Portail de suivi des versions, documentation et outils d'intelligence artificielle de mDevsLabs.",
  icons: {
    icon: "/favicon.ico",
    shortcut: "/favicon.ico",
    apple: "/logo.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const changelogs = getChangelogs();
  const news = getNewsArticles();

  return (
    <html
      lang="fr"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://upload.fs.fr" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://cdn.botpress.cloud" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://upload.fs.fr" />
        <link rel="dns-prefetch" href="https://cdn.botpress.cloud" />
      </head>
      <body
        className="md-root antialiased font-sans min-h-[100dvh] flex flex-col pt-safe-header overflow-x-hidden relative bg-white text-zinc-950 selection:bg-zinc-900 selection:text-white"
      >
        <ThemeProvider className="contents" glass={false} theme="light" variant="chatgpt">
          <MotionProvider>
            <ToastProvider>
              <AuthProvider>
                <OnboardingProvider>
                <Navbar changelogs={changelogs} news={news} />
                <CookieBanner />
                {/* Voile d'ambiance monochrome optimisé GPU */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
                >
                  <div className="absolute -top-24 -left-24 h-96 w-96 will-change-transform animate-orb-a">
                    <div className="h-full w-full rounded-full bg-zinc-400/15 blur-[120px]"></div>
                  </div>
                  <div className="absolute top-1/3 -right-24 h-80 w-80 will-change-transform animate-orb-b">
                    <div className="h-full w-full rounded-full bg-neutral-300/20 blur-[100px]"></div>
                  </div>
                  <div className="absolute -bottom-32 left-1/4 h-80 w-80 will-change-transform animate-orb-c [animation-delay:-24s]">
                    <div className="h-full w-full rounded-full bg-zinc-300/15 blur-[110px]"></div>
                  </div>
                </div>

                <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-8 pb-12 md:pb-32 pt-6 z-10">
                  {children}
                </main>

                <SiteFooter />

                {/* Barre décorative monochrome */}
                <div
                  aria-hidden="true"
                  className="fixed bottom-0 left-0 w-full h-1 bg-gradient-to-r from-zinc-900 via-zinc-500 to-zinc-900 dark:from-zinc-100 dark:via-zinc-500 dark:to-zinc-100 z-50 pointer-events-none"
                />
                </OnboardingProvider>
              </AuthProvider>
            </ToastProvider>
            <BackToTop />
            <StatusWidget />
          </MotionProvider>
        </ThemeProvider>
        <Script src="https://cdn.botpress.cloud/webchat/v3.6/inject.js" strategy="lazyOnload" />
        <Script src="https://files.bpcontent.cloud/2026/05/02/11/20260502114920-JBX5UCAM.js" strategy="lazyOnload" />
      </body>
    </html>
  );
}
