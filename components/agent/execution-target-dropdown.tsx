"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  CloudIcon,
  FolderIcon,
  LaptopIcon,
  LockIcon,
  SettingsIcon,
} from "@mdevs/icons";
import Link from "next/link";
import useSWR from "swr";
import type { SelectedExecutionTarget } from "@/components/agent/execution-target-picker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn, fetcher } from "@/lib/utils";

export type ExecutionDeviceOption = {
  hasTunnel?: boolean;
  id: string;
  name: string;
  status: "online" | "offline" | "cli_open_only";
  protocolCompatible: boolean;
  lastSeenAt: string;
  roots: Array<{
    id: string;
    canonicalPath: string;
    status: "pending_device_approval" | "approved" | "revoked";
  }>;
};

function shortPathLabel(dir: string): string {
  const parts = dir.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.at(-1) ?? dir;
}

/**
 * Bouton menu déroulant de sélection du lieu d'exécution pour Agent et Plan
 * sur mAI Web : Cloud (VM virtuelle) ou un appareil CLI connecté.
 *
 * Une fois la conversation créée (`locked = true`), le lieu d'exécution est
 * figé et affiché en lecture seule.
 */
export function ExecutionTargetDropdown({
  canUseRemote = true,
  disabled = false,
  locked = false,
  mode,
  onChange,
  value,
}: {
  canUseRemote?: boolean;
  disabled?: boolean;
  locked?: boolean;
  mode: "agent" | "plan";
  onChange: (next: SelectedExecutionTarget) => void;
  value: SelectedExecutionTarget;
}) {
  const { data } = useSWR<{
    devices: ExecutionDeviceOption[];
    remoteControlEnabled: boolean;
  }>("/api/code/devices", fetcher, {
    dedupingInterval: 15_000,
    revalidateOnFocus: true,
  });

  const devices = data?.devices ?? [];
  const remoteEnabled = Boolean(data?.remoteControlEnabled) && canUseRemote;

  const triggerLabel =
    value.kind === "cloud"
      ? "Cloud (VM virtuelle)"
      : `${value.deviceName} · ${shortPathLabel(value.directory)}`;

  if (locked) {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground"
        data-testid="execution-target-locked"
        title="Le lieu d'exécution est figé pour toute cette conversation."
      >
        {value.kind === "cloud" ? (
          <CloudIcon className="size-3.5 shrink-0" />
        ) : (
          <LaptopIcon className="size-3.5 shrink-0" />
        )}
        <span className="max-w-[180px] truncate">{triggerLabel}</span>
        <LockIcon className="size-3 shrink-0 opacity-65" />
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={`Lieu d'exécution (${mode === "plan" ? "Plan" : "Agent"}) : ${triggerLabel}`}
          className={cn(
            "inline-flex min-h-11 cursor-pointer touch-manipulation items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0",
            value.kind === "device"
              ? "border-info/40 bg-info/10 text-info hover:bg-info/15"
              : "border-border/40 bg-card/60 text-muted-foreground hover:border-border hover:text-foreground"
          )}
          data-testid="execution-target-dropdown"
          disabled={disabled}
          type="button"
        >
          {value.kind === "cloud" ? (
            <CloudIcon className="size-3.5 shrink-0" />
          ) : (
            <LaptopIcon className="size-3.5 shrink-0" />
          )}
          <span className="max-w-[180px] truncate">{triggerLabel}</span>
          <ChevronDownIcon className="size-3 shrink-0 opacity-70" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
          Lieu d&apos;exécution ({mode === "plan" ? "Plan" : "Agent"})
        </DropdownMenuLabel>

        <DropdownMenuItem onClick={() => onChange({ kind: "cloud" })}>
          <CloudIcon className="size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-foreground">
              Cloud (VM virtuelle)
            </p>
            <p className="text-[11px] text-muted-foreground">
              Exécution dans la VM cloud isolée
            </p>
          </div>
          {value.kind === "cloud" ? (
            <CheckIcon className="size-3.5 shrink-0 text-success" />
          ) : null}
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
          Appareils disponibles
        </DropdownMenuLabel>

        {devices.length === 0 ? (
          <div className="px-2 py-2 text-[11px] leading-snug text-muted-foreground">
            Aucun appareil enregistré. Connectez-vous depuis mAICLI (
            <code className="font-mono">mai login</code> ou{" "}
            <code className="font-mono">/login</code>) pour exécuter en local.
          </div>
        ) : (
          devices.map((device) => {
            const approvedRoots = device.roots.filter(
              (r) => r.status === "approved"
            );
            const tunnelReady = device.hasTunnel !== false;
            const selectable =
              remoteEnabled &&
              device.status !== "offline" &&
              tunnelReady &&
              device.protocolCompatible &&
              approvedRoots.length > 0;
            const isSelectedDevice =
              value.kind === "device" && value.deviceId === device.id;

            const statusDotClass =
              device.status === "offline"
                ? "bg-muted-foreground/40"
                : !tunnelReady || device.status === "cli_open_only"
                  ? "bg-warning"
                  : "bg-success";

            const statusText = canUseRemote
              ? data?.remoteControlEnabled
                ? device.status === "offline"
                  ? "Hors ligne"
                  : tunnelReady
                    ? device.protocolCompatible
                      ? approvedRoots.length === 0
                        ? "Aucun dossier autorisé (mai dossiers ajouter)"
                        : device.status === "online"
                          ? "En ligne"
                          : "CLI ouvert"
                      : "Mise à jour CLI requise"
                    : "Tunnel distant inactif (relancez mAICLI)"
                : "Contrôle à distance désactivé"
              : "Forfait Plus, Pro ou Max requis";

            if (selectable && approvedRoots.length > 1) {
              return (
                <DropdownMenuSub key={device.id}>
                  <DropdownMenuSubTrigger>
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        statusDotClass
                      )}
                    />
                    <LaptopIcon className="size-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground">
                        {device.name}
                      </p>
                      <p className="text-[10.5px] text-muted-foreground">
                        {statusText} · {approvedRoots.length} dossiers
                      </p>
                    </div>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-64">
                    <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                      Choisir un dossier autorisé
                    </DropdownMenuLabel>
                    {approvedRoots.map((root) => {
                      const active =
                        isSelectedDevice &&
                        value.directory === root.canonicalPath;
                      return (
                        <DropdownMenuItem
                          key={root.id}
                          onClick={() =>
                            onChange({
                              deviceId: device.id,
                              deviceName: device.name,
                              directory: root.canonicalPath,
                              kind: "device",
                              rootId: root.id,
                            })
                          }
                        >
                          <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                            {root.canonicalPath}
                          </span>
                          {active ? (
                            <CheckIcon className="size-3.5 shrink-0 text-success" />
                          ) : null}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              );
            }

            const onlyRoot = approvedRoots[0];
            return (
              <DropdownMenuItem
                disabled={!selectable}
                key={device.id}
                onClick={() => {
                  if (!onlyRoot) return;
                  onChange({
                    deviceId: device.id,
                    deviceName: device.name,
                    directory: onlyRoot.canonicalPath,
                    kind: "device",
                    rootId: onlyRoot.id,
                  });
                }}
              >
                <span
                  className={cn("size-2 shrink-0 rounded-full", statusDotClass)}
                />
                <LaptopIcon className="size-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-foreground">
                    {device.name}
                  </p>
                  <p className="truncate text-[10.5px] text-muted-foreground">
                    {selectable && onlyRoot
                      ? `${statusText} · ${shortPathLabel(onlyRoot.canonicalPath)}`
                      : statusText}
                  </p>
                </div>
                {isSelectedDevice ? (
                  <CheckIcon className="size-3.5 shrink-0 text-success" />
                ) : null}
              </DropdownMenuItem>
            );
          })
        )}

        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <Link href="/settings?tab=devices">
            <SettingsIcon className="size-3.5" />
            <span className="text-xs">Gérer mes appareils</span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
