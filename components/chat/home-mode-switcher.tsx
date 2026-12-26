"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { AgentModeSwitcher } from "@/components/agent/agent-mode-switcher";
import { MayUpgradeDialog } from "@/components/may/may-upgrade-dialog";
import { useTier } from "@/hooks/use-tier";
import type { AgentMode } from "@/lib/agent/channel";
import { resolveMayDisplayName } from "@/lib/may/contracts";
import { cn, fetcher } from "@/lib/utils";

type MayStatusLite = {
  allowed: boolean;
  displayName?: string | null;
  reason?: string;
  tier?: string;
  urgentBadgeCount?: number;
};

// Emplacement unique du sélecteur Chat | Agent | Plan | May sur l'accueil.
export function HomeModeSwitcher({
  className,
  lockedModes,
  mode,
  onBlockedAgentSelect,
  onModeChange,
}: {
  className?: string;
  lockedModes?: Partial<Record<AgentMode, boolean>>;
  mode: AgentMode;
  onBlockedAgentSelect?: () => void;
  onModeChange: (mode: AgentMode) => void;
}) {
  const router = useRouter();
  const { isFree, loaded, normalized } = useTier();
  const [mayUpgradeOpen, setMayUpgradeOpen] = useState(false);

  const { data: mayStatus, mutate: mutateMayStatus } = useSWR<MayStatusLite>(
    "/api/may/status",
    fetcher,
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );

  // Réactualiser le statut May lorsque le forfait utilisateur change en session
  // (ex. passage Free -> Plus sans rechargement complet).
  const prevTierRef = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded) {
      return;
    }
    if (prevTierRef.current !== normalized) {
      prevTierRef.current = normalized;
      void mutateMayStatus();
    }
  }, [loaded, normalized, mutateMayStatus]);

  const handleSelect = (next: AgentMode) => {
    if (next === "may") {
      // Un compte Free avec données gelées garde l'accès lecture/export sur /may.
      if (mayStatus?.allowed && mayStatus.reason === "frozen") {
        router.push("/may");
        return;
      }
      // Aucune exception Desktop Free : un compte Free voit toujours le
      // dialogue d'upgrade sans création de fil ni de donnée May.
      if (
        (loaded && isFree) ||
        (!loaded &&
          mayStatus &&
          !mayStatus.allowed &&
          mayStatus.reason === "plan_required")
      ) {
        setMayUpgradeOpen(true);
        return;
      }
      // Si le cache client `/api/may/status` est encore sur un ancien `plan_required`
      // alors que le profil signale désormais un forfait payant, on laisse `/may`
      // arbitrer côté serveur et on rafraîchit le cache en arrière-plan.
      if (
        loaded &&
        !isFree &&
        mayStatus &&
        !mayStatus.allowed &&
        mayStatus.reason === "plan_required"
      ) {
        void mutateMayStatus();
        router.push("/may");
        return;
      }
      if (mayStatus && !mayStatus.allowed) {
        if (mayStatus.reason === "unauthorized") {
          router.push("/may");
          return;
        }
        if (mayStatus.reason === "unavailable") {
          toast.error(
            "Impossible de vérifier l'accès à May pour le moment. Réessayez."
          );
          return;
        }
        if (mayStatus.reason === "global_disabled") {
          toast.info("May est temporairement indisponible.");
          return;
        }
        toast.info("May n'est pas encore activée sur votre compte.");
        return;
      }
      router.push("/may");
      return;
    }
    onModeChange(next);
  };

  return (
    <>
      <div
        className={cn("flex w-full shrink-0 justify-center", className)}
        data-testid="home-mode-switcher"
      >
        <AgentModeSwitcher
          lockedModes={lockedModes}
          mayLabel={resolveMayDisplayName(mayStatus?.displayName)}
          mayUrgentBadge={Boolean((mayStatus?.urgentBadgeCount ?? 0) > 0)}
          mode={mode}
          onBlockedAgentSelect={onBlockedAgentSelect}
          onBlockedModeSelect={(blockedId) => {
            if (blockedId === "may") {
              setMayUpgradeOpen(true);
              return;
            }
            onBlockedAgentSelect?.();
          }}
          onModeChange={handleSelect}
        />
      </div>
      <MayUpgradeDialog
        onOpenChange={setMayUpgradeOpen}
        open={mayUpgradeOpen}
      />
    </>
  );
}
