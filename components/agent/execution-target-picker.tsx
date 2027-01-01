"use client";

import { CloudIcon, FolderIcon, LaptopIcon, LockIcon } from "@mdevs/icons";
import useSWR from "swr";
import { fetcher } from "@/lib/utils";

type DeviceOption = {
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

export type SelectedExecutionTarget =
  | { kind: "cloud" }
  | {
      kind: "device";
      deviceId: string;
      deviceName: string;
      directory: string;
      rootId?: string;
    };

/**
 * Sélecteur de lieu d'exécution à la création d'une conversation Agent ou Plan
 * (CLI-D7, CLI-D8, RUN-1).
 *
 * - Jamais affiché en mode Chat ni May (toujours Cloud).
 * - Les appareils hors ligne sont affichés comme tels et non sélectionnables.
 * - Une fois la conversation créée, le lieu est figé et affiché en lecture seule.
 */
export function ExecutionTargetPicker({
  mode,
  value,
  onChange,
  locked = false,
  canUseRemote = true,
}: {
  mode: "agent" | "plan";
  value: SelectedExecutionTarget;
  onChange: (next: SelectedExecutionTarget) => void;
  locked?: boolean;
  canUseRemote?: boolean;
}) {
  const { data } = useSWR<{
    devices: DeviceOption[];
    remoteControlEnabled: boolean;
  }>("/api/code/devices", fetcher);

  const devices = data?.devices ?? [];
  const remoteEnabled = Boolean(data?.remoteControlEnabled) && canUseRemote;

  if (locked) {
    return <ExecutionTargetBadge target={value} />;
  }

  const selectedDevice =
    value.kind === "device"
      ? devices.find((d) => d.id === value.deviceId)
      : undefined;
  const approvedRoots =
    selectedDevice?.roots.filter((r) => r.status === "approved") ?? [];

  return (
    <div
      aria-label={`Lieu d'exécution pour le mode ${mode === "plan" ? "Plan" : "Agent"}`}
      className="flex flex-wrap items-center gap-2 text-xs"
    >
      <button
        className="chip inline-flex items-center gap-1.5"
        data-active={value.kind === "cloud"}
        onClick={() => onChange({ kind: "cloud" })}
        type="button"
      >
        <CloudIcon className="size-3.5" />
        Cloud
      </button>

      {devices.map((device) => {
        const tunnelReady = device.hasTunnel !== false;
        const selectable =
          remoteEnabled &&
          device.status !== "offline" &&
          tunnelReady &&
          device.protocolCompatible &&
          device.roots.some((r) => r.status === "approved");
        const isActive =
          value.kind === "device" && value.deviceId === device.id;
        const firstRoot = device.roots.find((r) => r.status === "approved");
        const disabledReason = canUseRemote
          ? data?.remoteControlEnabled
            ? device.status === "offline"
              ? `Appareil hors ligne (vu le ${new Date(device.lastSeenAt).toLocaleString("fr-FR")})`
              : tunnelReady
                ? device.protocolCompatible
                  ? firstRoot
                    ? undefined
                    : "Ajoutez d'abord un dossier autorisé avec « mai dossiers ajouter »"
                  : "Mettez à jour le CLI avec « mai update »"
                : "Tunnel distant inactif sur cet appareil. Relancez mAICLI ou exécutez « mai service set remote true »."
            : "Contrôle à distance désactivé sur cette instance"
          : "Contrôle à distance réservé aux forfaits Plus, Pro et Max";

        return (
          <button
            className="chip inline-flex items-center gap-1.5 disabled:opacity-50"
            data-active={isActive}
            disabled={!selectable}
            key={device.id}
            onClick={() => {
              if (!firstRoot) return;
              onChange({
                deviceId: device.id,
                deviceName: device.name,
                directory: firstRoot.canonicalPath,
                kind: "device",
                rootId: firstRoot.id,
              });
            }}
            title={disabledReason ?? `Exécuter sur ${device.name}`}
            type="button"
          >
            <LaptopIcon className="size-3.5" />
            <span>{device.name}</span>
            {device.status === "offline" && (
              <span className="text-muted-foreground">(hors ligne)</span>
            )}
          </button>
        );
      })}

      {value.kind === "device" && approvedRoots.length > 0 && (
        <label className="inline-flex items-center gap-1.5">
          <FolderIcon className="size-3.5 text-muted-foreground" />
          <select
            aria-label="Dossier autorisé cible"
            className="field-input py-1 text-xs font-mono"
            onChange={(e) => {
              const root = approvedRoots.find(
                (r) => r.canonicalPath === e.target.value
              );
              onChange({
                ...value,
                directory: e.target.value,
                rootId: root?.id,
              });
            }}
            value={value.directory}
          >
            {approvedRoots.map((root) => (
              <option key={root.id} value={root.canonicalPath}>
                {root.canonicalPath}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/**
 * Badge permanent indiquant le lieu d'exécution figé d'une conversation (CLI-D7).
 */
export function ExecutionTargetBadge({
  target,
}: {
  target: SelectedExecutionTarget;
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground"
      title="Le lieu d'exécution est figé pour toute la durée de cette conversation."
    >
      {target.kind === "cloud" ? (
        <>
          <CloudIcon className="size-3" />
          <span>Cloud</span>
        </>
      ) : (
        <>
          <LaptopIcon className="size-3" />
          <span className="font-medium text-foreground">
            {target.deviceName}
          </span>
          <span className="max-w-44 truncate font-mono">
            {target.directory}
          </span>
        </>
      )}
      <LockIcon className="size-2.5 opacity-60" />
    </span>
  );
}
