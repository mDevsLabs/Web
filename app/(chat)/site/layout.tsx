import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "@mdevs/ui/styles.css";
import "@/components/site/site.css";
import { SiteAssistantWidget } from "@/components/site/assistant/site-assistant-widget";
import { AuthProvider } from "@/components/site/auth-provider";
import { BackToTop } from "@/components/site/back-to-top";
import { DownloadsImagePreload } from "@/components/site/downloads-preload";
import { SiteFooter } from "@/components/site/footer";
import { MotionProvider } from "@/components/site/motion-provider";
import { Navbar } from "@/components/site/navbar";
import { OnboardingProvider } from "@/components/site/onboarding/onboarding-provider";
import { SiteThemeSync } from "@/components/site/theme-sync";
import { CookieBanner, ToastProvider } from "@/components/site/ui/index";
import { getMaiSessionToken, getMaiUser } from "@/lib/auth/session";
import { getChangelogs } from "@/lib/site/changelog";
import { getNewsArticles } from "@/lib/site/news";

export const instant = false;

export const metadata: Metadata = {
  description:
    "Découvrez mAI, la plateforme d'intelligence artificielle conçue par mDevsLabs : modèles, applications, actualités, tarifs et assistance.",
  icons: {
    apple: "/site/logo.png",
    icon: "/site/favicon.ico",
    shortcut: "/site/favicon.ico",
  },
  title: {
    default: "mAI — L'assistant IA simple et complet",
    template: "%s | mAI",
  },
};

export const viewport: Viewport = {
  initialScale: 1,
  // La barre du navigateur suit le thème effectif (clair par défaut, sombre
  // sous préférence système — le choix mAI pose aussi `dark` sur <html>).
  themeColor: [
    { color: "#ffffff", media: "(prefers-color-scheme: light)" },
    { color: "#0d0d10", media: "(prefers-color-scheme: dark)" },
  ],
  viewportFit: "cover",
  width: "device-width",
};

export default async function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  const token = await getMaiSessionToken();
  const user = token ? await getMaiUser(token) : null;
  const changelogs = getChangelogs();
  const news = getNewsArticles();

  // Mapping AuthUser
  const initialUser = user
    ? {
        avatarUrl: user.avatarUrl ?? undefined,
        email: user.email,
        id: user.id,
        phone: user.phone,
        tier: user.tier,
        username: user.username,
      }
    : null;

  return (
    <div className="site-root md-root min-h-screen flex flex-col relative bg-white text-zinc-950 dark:bg-[#0d0d10] dark:text-zinc-100 w-full overflow-x-hidden selection:bg-zinc-900 selection:text-white">
      <SiteThemeSync>
        <MotionProvider>
          <ToastProvider>
            <AuthProvider initialUser={initialUser}>
              <OnboardingProvider>
                <DownloadsImagePreload />
                <Navbar changelogs={changelogs} news={news} />
                <CookieBanner />

                {/* Voile d'ambiance monochrome optimisé GPU */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none fixed inset-0 -z-10 overflow-hidden contain-paint"
                >
                  <div className="absolute -top-24 -left-24 h-96 w-96 transform-gpu will-change-transform animate-orb-a">
                    <div className="h-full w-full rounded-full bg-zinc-400/15 blur-[90px]" />
                  </div>
                  <div className="absolute top-1/3 -right-24 h-80 w-80 transform-gpu will-change-transform animate-orb-b">
                    <div className="h-full w-full rounded-full bg-neutral-300/20 blur-[80px]" />
                  </div>
                  <div className="absolute -bottom-32 left-1/4 h-80 w-80 transform-gpu will-change-transform animate-orb-c [animation-delay:-24s]">
                    <div className="h-full w-full rounded-full bg-zinc-300/15 blur-[80px]" />
                  </div>
                </div>

                <main className="relative z-20 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-8 pb-16 pt-28 sm:pt-32">
                  {children}
                </main>

                <SiteFooter />
              </OnboardingProvider>
            </AuthProvider>
          </ToastProvider>
          <BackToTop />
          <SiteAssistantWidget />
        </MotionProvider>
      </SiteThemeSync>
    </div>
  );
}
