"use client";

import { useCallback, useEffect, useState } from "react";

export interface MaiDesktopBridge {
  applyWebUpdate?: () => Promise<{ error?: string; success: boolean }>;
  getCodeStatus?: () => Promise<{
    installed?: boolean;
    running?: boolean;
    activeWorkspace?: string | null;
    version?: string;
    /** Renseigné quand le payload embarqué est incomplet ou incohérent. */
    error?: string;
  }>;
  getUpdateState?: () => Promise<{
    appUpdate?: { version?: string } | null;
    webPending?: boolean;
  }>;
  hasCode?: boolean;
  isElectron?: boolean;
  launchMaiCode?: (opts?: {
    workspacePath?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  onUpdateAvailable?: (
    callback: (payload?: { version?: string } | null) => void
  ) => () => void;
  onWebUpdate?: (
    callback: (payload?: { pending?: boolean }) => void
  ) => () => void;
  openAbout?: () => Promise<void>;
  openCli?: () => Promise<{ success: boolean; error?: string }>;
  platform?: string;
  quit?: () => void;
  retryConnection?: () => Promise<{ success: boolean }>;
  version?: string;
}

declare global {
  interface Window {
    maiDesktop?: MaiDesktopBridge;
    maiShell?: unknown;
  }
}

/**
 * Hook détectant si l'application s'exécute dans l'application de bureau native mAI Desktop (Electron).
 */
export function useIsDesktopApp(): {
  isDesktop: boolean;
  isChecking: boolean;
  platform?: string;
  version?: string;
  hasCode: boolean;
  launchMaiCode: (opts?: {
    workspacePath?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  openCli: () => Promise<{ success: boolean; error?: string }>;
} {
  const [isDesktop, setIsDesktop] = useState<boolean>(false);
  const [isChecking, setIsChecking] = useState<boolean>(true);
  const [platform, setPlatform] = useState<string | undefined>(undefined);
  const [version, setVersion] = useState<string | undefined>(undefined);
  const [hasCode, setHasCode] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (typeof window !== "undefined") {
      const desktop = window.maiDesktop;
      const shell = window.maiShell;
      const detected = Boolean(desktop?.isElectron || shell);
      setIsDesktop(detected);
      setPlatform(desktop?.platform);
      setVersion(desktop?.version);
      setHasCode(Boolean(desktop?.hasCode || shell));
      const readStatus = desktop?.getCodeStatus;
      if (readStatus) {
        void readStatus()
          .then((status) => {
            if (active && typeof status.installed === "boolean")
              setHasCode(status.installed);
          })
          .catch(() => {});
      }
      setIsChecking(false);
    }
    return () => {
      active = false;
    };
  }, []);

  const launchMaiCode = useCallback(
    async (opts?: { workspacePath?: string }) => {
      try {
        const launcher =
          typeof window === "undefined"
            ? undefined
            : window.maiDesktop?.launchMaiCode;
        if (launcher) {
          return await launcher(opts);
        }
        return {
          error: "Environnement de bureau non disponible",
          success: false,
        };
      } catch {
        return {
          error:
            "Le lancement de mAI Code a échoué. Réessayez depuis l’application de bureau.",
          success: false,
        };
      }
    },
    []
  );

  const openCli = useCallback(async () => {
    try {
      if (typeof window !== "undefined" && window.maiDesktop?.openCli) {
        return await window.maiDesktop.openCli();
      }
      return {
        error:
          "Le terminal mAI CLI nécessite l’application de bureau mAI Desktop.",
        success: false,
      };
    } catch {
      return {
        error: "Le lancement de mAI CLI a échoué.",
        success: false,
      };
    }
  }, []);

  return {
    hasCode,
    isChecking,
    isDesktop,
    launchMaiCode,
    openCli,
    platform,
    version,
  };
}
