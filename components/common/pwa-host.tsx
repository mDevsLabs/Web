"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Hook client d'installation PWA sur geste utilisateur uniquement (aucune
 * modale forcée au chargement).
 */
export function useHostPwaInstall() {
  const [canInstall, setCanInstall] = useState(Boolean(deferredPrompt));
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    setIsStandalone(
      window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
    const sync = () => setCanInstall(Boolean(deferredPrompt));
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    if (!deferredPrompt) {
      return false;
    }
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    notifyListeners();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      return choice.outcome === "accepted";
    } catch {
      return false;
    }
  };

  return { canInstall, isStandalone, promptInstall };
}

/**
 * Enregistre l'unique Service Worker hôte (`/sw.js`) et capture
 * `beforeinstallprompt` en différé sans afficher de bannière intrusive.
 * Respecte le mode économie (`data-economy` / `data-veille`) : aucune
 * vérification périodique ni mise à jour forcée pendant une activité lourde.
 */
export function PwaHost() {
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      deferredPrompt = event as BeforeInstallPromptEvent;
      notifyListeners();
    };
    const onAppInstalled = () => {
      deferredPrompt = null;
      notifyListeners();
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    if ("serviceWorker" in navigator) {
      if (process.env.NODE_ENV === "production") {
        const register = () => {
          const html = document.documentElement;
          if (html.dataset.veille === "true") {
            return;
          }
          navigator.serviceWorker
            .register("/sw.js", { scope: "/", updateViaCache: "none" })
            .catch(() => undefined);
        };

        if (document.readyState === "complete") {
          register();
        } else {
          window.addEventListener("load", register, { once: true });
        }
      } else {
        // En développement, ne jamais enregistrer le SW : un cache-first sur
        // `/_next/static/` sert des chunks Turbopack périmés dont les fabriques
        // de modules (`data:<hash>` des Server Actions) n'existent plus.
        navigator.serviceWorker
          .getRegistrations()
          .then((registrations) =>
            Promise.all(registrations.map((reg) => reg.unregister()))
          )
          .catch(() => undefined);
        if ("caches" in window) {
          caches
            .keys()
            .then((keys) =>
              Promise.all(
                keys
                  .filter((key) => key.startsWith("mai-static-"))
                  .map((key) => caches.delete(key))
              )
            )
            .catch(() => undefined);
        }
      }
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  return null;
}
