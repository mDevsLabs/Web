"use client";

import { LaptopIcon, TerminalIcon, XIcon } from "@mdevs/icons";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import { RemoteWorkspaceDrawer } from "@/components/agent/remote-workspace-drawer";
import { ComputerWorkspacePanel } from "@/components/computer/computer-workspace-panel";
import { Button } from "@/components/ui/button";
import type { RemoteLiveStreamState } from "@/hooks/use-remote-run-stream";
import type { MayComputerLiveStateDTO } from "@/lib/may/computer/constants";
import type { DeviceSummary } from "./adapters";

/**
 * Panneaux latéraux (desktop) et tiroirs superposés (mobile/tablette) de la
 * coquille Agent pour l'espace de travail sur appareil local et la VM cloud.
 */
export function AgentSidePanels({
  chatId,
  devices,
  executionTarget,
  isNewChat,
  isPlanMode,
  isSettingsFree,
  onCloseRemoteDrawer,
  onCloseVmPanel,
  onRunRemoteCommand,
  onVmLiveChange,
  remoteDrawerOpen,
  remoteLiveStream,
  vmPanelOpen,
}: {
  chatId: string;
  devices?: DeviceSummary[];
  executionTarget: SelectedExecutionTarget;
  isNewChat: boolean;
  isPlanMode: boolean;
  isSettingsFree: boolean;
  onCloseRemoteDrawer: () => void;
  onCloseVmPanel: () => void;
  onRunRemoteCommand: (name: string, args: string) => Promise<void>;
  onVmLiveChange: (live: MayComputerLiveStateDTO | null) => void;
  remoteDrawerOpen: boolean;
  remoteLiveStream: RemoteLiveStreamState;
  vmPanelOpen: boolean;
}) {
  const showRemote = executionTarget.kind === "device" && remoteDrawerOpen;
  const deviceOnline =
    executionTarget.kind === "device" &&
    (devices?.find((d) => d.id === executionTarget.deviceId)?.status ??
      "online") !== "offline";

  return (
    <>
      {showRemote ? (
        <>
          <aside
            aria-label="Espace de travail appareil local"
            className="hidden h-full w-[420px] shrink-0 flex-col border-l border-border/50 bg-card/40 lg:flex xl:w-[460px]"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-2.5">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                <LaptopIcon className="size-4 text-muted-foreground" />
                {executionTarget.deviceName} · Espace local
              </span>
              <Button
                aria-label="Fermer le panneau appareil"
                onClick={onCloseRemoteDrawer}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden p-4">
              <RemoteWorkspaceDrawer
                artifacts={remoteLiveStream.artifacts}
                canControlRemote={!isSettingsFree}
                deviceId={executionTarget.deviceId}
                deviceName={executionTarget.deviceName}
                deviceOnline={deviceOnline}
                directory={executionTarget.directory}
                liveShells={remoteLiveStream.shells}
                liveTools={remoteLiveStream.tools}
                onRunCommand={onRunRemoteCommand}
              />
            </div>
          </aside>

          <div className="fixed inset-0 z-50 flex justify-end bg-background/60 backdrop-blur-xs lg:hidden">
            <aside
              aria-label="Espace de travail appareil local"
              className="flex h-full w-full max-w-md flex-col border-l border-border/60 bg-background shadow-xl"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                  <LaptopIcon className="size-4 text-muted-foreground" />
                  {executionTarget.deviceName} · Espace local
                </span>
                <Button
                  aria-label="Fermer le panneau appareil"
                  onClick={onCloseRemoteDrawer}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <XIcon className="size-4" />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
                <RemoteWorkspaceDrawer
                  artifacts={remoteLiveStream.artifacts}
                  canControlRemote={!isSettingsFree}
                  deviceId={executionTarget.deviceId}
                  deviceName={executionTarget.deviceName}
                  deviceOnline={deviceOnline}
                  directory={executionTarget.directory}
                  liveShells={remoteLiveStream.shells}
                  liveTools={remoteLiveStream.tools}
                  onRunCommand={onRunRemoteCommand}
                />
              </div>
            </aside>
          </div>
        </>
      ) : null}

      {vmPanelOpen ? (
        <>
          <aside
            aria-label="Machine virtuelle cloud"
            className="hidden h-full w-[420px] shrink-0 flex-col border-l border-border/50 bg-card/40 lg:flex xl:w-[460px]"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-2.5">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                <TerminalIcon className="size-4 text-muted-foreground" />
                Terminal VM
              </span>
              <Button
                aria-label="Fermer le panneau Machine virtuelle"
                onClick={onCloseVmPanel}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden p-4">
              <ComputerWorkspacePanel
                apiBase="/api/computer"
                chatId={isNewChat ? undefined : chatId}
                isFree={isSettingsFree}
                onLiveChange={onVmLiveChange}
                readOnly={isPlanMode}
                variant="sidebar"
              />
            </div>
          </aside>

          <div className="fixed inset-0 z-50 flex justify-end bg-background/60 backdrop-blur-xs lg:hidden">
            <aside
              aria-label="Machine virtuelle cloud"
              className="flex h-full w-full max-w-md flex-col border-l border-border/60 bg-background shadow-xl"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-4 py-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                  <TerminalIcon className="size-4 text-muted-foreground" />
                  Terminal VM
                </span>
                <Button
                  aria-label="Fermer le panneau Machine virtuelle"
                  onClick={onCloseVmPanel}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <XIcon className="size-4" />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
                <ComputerWorkspacePanel
                  apiBase="/api/computer"
                  chatId={isNewChat ? undefined : chatId}
                  isFree={isSettingsFree}
                  onLiveChange={onVmLiveChange}
                  readOnly={isPlanMode}
                  variant="sidebar"
                />
              </div>
            </aside>
          </div>
        </>
      ) : null}
    </>
  );
}
