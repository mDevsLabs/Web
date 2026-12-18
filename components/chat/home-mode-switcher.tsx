"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { AgentModeSwitcher } from "@/components/agent/agent-mode-switcher";
import { MayUpgradeDialog } from "@/components/may/may-upgrade-dialog";
import { useTier } from "@/hooks/use-tier";
import type { AgentMode } from "@/lib/agent/channel";
import { cn, fetcher } from "@/lib/utils";

type MayStatusLite = {
  allowed: boolean;
  reason?: string;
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
  const { isFree, loaded } = useTier();
  const [mayUpgradeOpen, setMayUpgradeOpen] = useState(false);

  const { data: mayStatus } = useSWR<MayStatusLite>(
    "/api/may/status",
    fetcher,
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );

  const handleSelect = (next: AgentMode) => {
    if (next === "may") {
      // Aucune exception Desktop Free : un compte Free voit toujours le
      // dialogue d'upgrade sans création de fil ni de donnée May.
      if (
        (loaded && isFree) ||
        (mayStatus &&
          !mayStatus.allowed &&
          mayStatus.reason === "plan_required")
      ) {
        setMayUpgradeOpen(true);
        return;
      }
      if (mayStatus && !mayStatus.allowed) {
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
