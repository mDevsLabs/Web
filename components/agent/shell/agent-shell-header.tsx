"use client";

import { EyeIcon, LaptopIcon, PanelLeftIcon } from "@mdevs/icons";
import { AgentChannelBadge } from "@/components/agent/alpha-badge";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import { ComputerStatusBadge } from "@/components/computer/computer-status-badge";
import { Button } from "@/components/ui/button";
import type { AgentChannel } from "@/lib/agent/channel";
import type { MayComputerLiveStateDTO } from "@/lib/may/computer/constants";
import type { DeviceSummary } from "./adapters";

/**
 * En-tête de la coquille Agent : le sélecteur Chat | Agent vit désormais dans
 * la pile d'accueil (`HomeModeSwitcher`), donc l'en-tête ne porte que l'accès
 * à la navigation mobile/desktop, le badge de cible (appareil ou VM) et le
 * statut du canal.
 */
export function AgentShellHeader({
  channel,
  devices,
  executionTarget,
  isNewChat,
  isPlanMode,
  isSettingsFree,
  onSwitchRemoteMode,
  onToggleRemoteDrawer,
  onToggleSidebar,
  onToggleVmPanel,
  remoteDrawerOpen,
  vmLive,
  vmPanelOpen,
}: {
  channel: AgentChannel;
  devices?: DeviceSummary[];
  executionTarget: SelectedExecutionTarget;
  isNewChat: boolean;
  isPlanMode: boolean;
  isSettingsFree: boolean;
  onSwitchRemoteMode: (nextMode: "agent" | "plan") => void;
  onToggleRemoteDrawer: () => void;
  onToggleSidebar: () => void;
  onToggleVmPanel: () => void;
  remoteDrawerOpen: boolean;
  vmLive: MayComputerLiveStateDTO | null;
  vmPanelOpen: boolean;
}) {
  const selectedDevice =
    executionTarget.kind === "device"
      ? devices?.find((d) => d.id === executionTarget.deviceId)
      : undefined;
  const isSelectedDeviceOffline =
    executionTarget.kind === "device" &&
    (selectedDevice?.status ?? "online") === "offline";
  const isSelectedDeviceTunnelUnavailable =
    executionTarget.kind === "device" && selectedDevice?.hasTunnel === false;
  const isSelectedDeviceDegraded =
    isSelectedDeviceOffline || isSelectedDeviceTunnelUnavailable;
  const deviceButtonTitle = isSelectedDeviceOffline
    ? "Appareil hors ligne — cliquez pour voir Fichiers, Diffs Git et Commandes CLI"
    : isSelectedDeviceTunnelUnavailable
      ? "Tunnel distant inactif sur cet appareil — relancez mAICLI ou « mai service restart »"
      : "Ouvrir Fichiers, Diffs Git et Commandes CLI";

  return (
    <header className="flex h-[calc(env(safe-area-inset-top)+2.75rem)] shrink-0 items-center justify-between gap-2 border-b border-border/40 px-3 pt-[env(safe-area-inset-top)] md:px-5">
      <Button
        aria-label="Afficher ou masquer la navigation"
        className="-ml-1 h-11 w-11 min-h-[44px] min-w-[44px] md:h-8 md:min-h-8 md:min-w-8 md:w-8"
        data-testid="agent-nav-toggle"
        onClick={onToggleSidebar}
        size="icon-sm"
        variant="ghost"
      >
        <PanelLeftIcon className="size-5 md:size-4" />
      </Button>

      <div className="flex items-center gap-2">
        {executionTarget.kind === "device" ? (
          <>
            <button
              aria-label="Afficher ou masquer l'espace appareil"
              aria-pressed={remoteDrawerOpen}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/60 bg-card/70 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
              onClick={onToggleRemoteDrawer}
              title={deviceButtonTitle}
              type="button"
            >
              <LaptopIcon className="size-3.5 text-muted-foreground" />
              <span className="max-w-32 truncate">
                {executionTarget.deviceName}
              </span>
              <span
                className={
                  isSelectedDeviceDegraded
                    ? "size-1.5 rounded-full bg-warning"
                    : "size-1.5 rounded-full bg-success"
                }
              />
            </button>
            {!isNewChat && !isSettingsFree ? (
              <button
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border/60 bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                onClick={() =>
                  onSwitchRemoteMode(isPlanMode ? "agent" : "plan")
                }
                title="Basculer entre Agent et Plan (lecture seule) sur l'appareil"
                type="button"
              >
                {isPlanMode ? "Passer en Agent" : "Passer en Plan"}
              </button>
            ) : null}
          </>
        ) : (
          <button
            aria-label="Afficher ou masquer la machine virtuelle"
            aria-pressed={vmPanelOpen}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2"
            data-testid="agent-vm-toggle"
            onClick={onToggleVmPanel}
            title="Ouvrir le panneau Machine virtuelle"
            type="button"
          >
            <ComputerStatusBadge
              compact
              isFree={isSettingsFree}
              live={vmLive}
            />
          </button>
        )}
        {isPlanMode ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-info/30 bg-info/10 px-2.5 py-0.5 text-xs font-medium text-info">
            <EyeIcon className="size-3.5" />
            Plan · Lecture seule
          </span>
        ) : null}
        <AgentChannelBadge channel={channel} />
      </div>
    </header>
  );
}
