import { WifiOffIcon } from "@mdevs/icons";
import type { Metadata } from "next";
import { OfflineRetryButton } from "@/components/common/offline-retry-button";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Hors ligne",
};

/**
 * Page hors-ligne servie par le service worker hôte lorsque la navigation
 * réseau échoue. Aucun accès DB ni cookie (prérendue statiquement).
 */
export default async function OfflinePage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
      <div className="surface-card max-w-md w-full flex flex-col items-center text-center gap-4">
        <div className="size-12 rounded-2xl border border-border/60 bg-muted/50 flex items-center justify-center text-muted-foreground">
          <WifiOffIcon className="size-6" />
        </div>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-lg font-semibold text-foreground">
            Vous êtes hors ligne
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            La connexion réseau est momentanément indisponible. Vérifiez votre
            accès Internet puis réessayez pour retrouver vos conversations et
            vos espaces mAI.
          </p>
        </div>
        <OfflineRetryButton />
      </div>
    </main>
  );
}
