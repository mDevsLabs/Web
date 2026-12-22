"use client";

import {
  AlertTriangleIcon,
  CheckIcon,
  FolderIcon,
  LaptopIcon,
  PlusIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "@mdevs/icons";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/utils";

type DeviceRootDTO = {
  id: string;
  canonicalPath: string;
  label: string | null;
  status: "pending_device_approval" | "approved" | "revoked";
  requestedFrom: "cli" | "web";
  approvedAt: string | null;
};

type CliDeviceDTO = {
  id: string;
  name: string;
  fingerprintShort: string;
  platform: string;
  arch: string;
  cliVersion: string;
  protocolCompatible: boolean;
  updateRecommended: boolean;
  availabilityMode: "background_service" | "cli_open_only";
  serviceInstalled: boolean;
  status: "online" | "offline" | "cli_open_only";
  autoApproveMode: "off" | "auto" | "yolo";
  lastSeenAt: string;
  roots: DeviceRootDTO[];
};

type DevicesResponse = {
  devices: CliDeviceDTO[];
  limit: number;
  remoteControlEnabled: boolean;
};

/**
 * Écran « Appareils » dans les réglages mAI Web (WEB-3, WEB-4, CLI-D5, D6, D8, D22, D25, D27, D34).
 *
 * Aucune URL OpenTunnel ni secret d'appareil n'est jamais affiché ni reçu par
 * ce composant (SEC-4).
 */
export function DevicesTab() {
  const searchParams = useSearchParams();
  const initialCliLoginCode = searchParams.get("cliLogin") ?? "";

  const { data, error, isLoading, mutate } = useSWR<DevicesResponse>(
    "/api/code/devices",
    fetcher,
    { revalidateOnFocus: true }
  );

  const [loginCode, setLoginCode] = useState(initialCliLoginCode);
  const [approvingLogin, setApprovingLogin] = useState(false);
  const [rootDraftByDevice, setRootDraftByDevice] = useState<
    Record<string, string>
  >({});
  const [renameDraftByDevice, setRenameDraftByDevice] = useState<
    Record<string, string>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const devices = data?.devices ?? [];
  const limit = data?.limit ?? 5;

  async function handleApproveBrowserLogin() {
    const code = loginCode.trim().toUpperCase();
    if (!code) return;
    setApprovingLogin(true);
    try {
      const res = await fetch("/api/code/auth/browser/approve", {
        body: JSON.stringify({ userCode: code }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!res.ok) {
        toast.error(
          payload.message ?? "Code de connexion CLI invalide ou expiré."
        );
        return;
      }
      toast.success(
        "Connexion CLI approuvée. Vous pouvez revenir dans votre terminal."
      );
      setLoginCode("");
      await mutate();
    } finally {
      setApprovingLogin(false);
    }
  }

  async function handleRename(deviceId: string) {
    const nextName = (renameDraftByDevice[deviceId] ?? "").trim();
    if (!nextName) return;
    setBusyId(deviceId);
    try {
      const res = await fetch(
        `/api/code/devices/${encodeURIComponent(deviceId)}`,
        {
          body: JSON.stringify({ name: nextName }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      if (!res.ok) {
        toast.error("Impossible de renommer cet appareil.");
        return;
      }
      toast.success("Nom de l'appareil mis à jour.");
      setRenameDraftByDevice((prev) => ({ ...prev, [deviceId]: "" }));
      await mutate();
    } finally {
      setBusyId(null);
    }
  }

  async function handleAvailabilityChange(
    deviceId: string,
    availabilityMode: "background_service" | "cli_open_only"
  ) {
    setBusyId(deviceId);
    try {
      const res = await fetch(
        `/api/code/devices/${encodeURIComponent(deviceId)}`,
        {
          body: JSON.stringify({ availabilityMode }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }
      );
      if (!res.ok) {
        toast.error("Impossible de modifier le mode de disponibilité.");
        return;
      }
      toast.success("Disponibilité de l'appareil enregistrée.");
      await mutate();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevoke(device: CliDeviceDTO) {
    const confirmed = window.confirm(
      `Révoquer « ${device.name} » ? Le tunnel sécurisé et les sessions CLI de cet appareil seront coupés immédiatement. Vos fichiers locaux restent intacts.`
    );
    if (!confirmed) return;
    setBusyId(device.id);
    try {
      const res = await fetch(
        `/api/code/devices/${encodeURIComponent(device.id)}`,
        {
          method: "DELETE",
        }
      );
      if (!res.ok) {
        toast.error("Impossible de révoquer cet appareil.");
        return;
      }
      toast.success(`Appareil « ${device.name} » révoqué immédiatement.`);
      await mutate();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRequestRoot(deviceId: string) {
    const rawPath = (rootDraftByDevice[deviceId] ?? "").trim();
    if (!rawPath) return;
    setBusyId(deviceId);
    try {
      const res = await fetch(
        `/api/code/devices/${encodeURIComponent(deviceId)}/roots`,
        {
          body: JSON.stringify({ path: rawPath }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!res.ok) {
        toast.error(payload.message ?? "Ce dossier ne peut pas être demandé.");
        return;
      }
      toast.success(
        "Demande envoyée. Validez-la localement sur l'appareil avec « mai dossiers valider »."
      );
      setRootDraftByDevice((prev) => ({ ...prev, [deviceId]: "" }));
      await mutate();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveRoot(deviceId: string, rootId: string) {
    setBusyId(deviceId);
    try {
      const res = await fetch(
        `/api/code/devices/${encodeURIComponent(deviceId)}/roots?rootId=${encodeURIComponent(rootId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("Impossible de retirer ce dossier autorisé.");
        return;
      }
      toast.success("Dossier retiré des racines autorisées.");
      await mutate();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="surface-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Appareils CLI enregistrés ({devices.length}/{limit})
            </h2>
            <p className="text-sm text-muted-foreground">
              Un appareil s&apos;enregistre automatiquement dès la connexion à{" "}
              <code>mai login</code> (jusqu&apos;à {limit} appareils par
              compte). Aucun dossier n&apos;est accessible à distance tant
              qu&apos;une racine n&apos;est pas autorisée sur l&apos;appareil.
            </p>
          </div>
          <Button
            disabled={isLoading}
            onClick={() => void mutate()}
            size="sm"
            variant="outline"
          >
            <RefreshCwIcon className="mr-1.5 size-3.5" />
            Actualiser
          </Button>
        </div>

        {devices.length >= limit && (
          <div className="surface-muted flex items-start gap-2.5 text-sm text-warning">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span>
              Limite de {limit} appareils atteinte. Pour activer le contrôle à
              distance sur une nouvelle machine, révoquez d&apos;abord un
              appareil ci-dessous (le mode local sur l&apos;appareil reste
              toujours utilisable).
            </span>
          </div>
        )}
      </div>

      {/* Approbation connexion CLI par navigateur (CLI-D22) */}
      <div className="surface-card space-y-3">
        <h3 className="text-sm font-medium">
          Approuver une connexion CLI depuis le navigateur
        </h3>
        <p className="text-xs text-muted-foreground">
          Saisissez le code affiché dans votre terminal après avoir choisi la
          connexion navigateur lors de <code>mai login</code>.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Code de connexion CLI"
            className="field-input max-w-xs font-mono uppercase"
            onChange={(e) => setLoginCode(e.target.value)}
            placeholder="ABCD-1234"
            type="text"
            value={loginCode}
          />
          <Button
            disabled={approvingLogin || !loginCode.trim()}
            onClick={() => void handleApproveBrowserLogin()}
            size="sm"
          >
            <CheckIcon className="mr-1.5 size-3.5" />
            Approuver la connexion
          </Button>
        </div>
      </div>

      {error && (
        <div className="surface-muted text-sm text-destructive">
          Impossible de charger la liste de vos appareils. Vérifiez votre
          connexion et réessayez.
        </div>
      )}

      {!isLoading && !error && devices.length === 0 && (
        <div className="surface-card space-y-2 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">
            Aucun appareil enregistré pour le moment
          </p>
          <p>
            Installez le CLI <code>mai</code> sur votre ordinateur, puis lancez{" "}
            <code>mai login</code> pour enregistrer automatiquement votre
            machine et synchroniser vos conversations.
          </p>
        </div>
      )}

      <div className="space-y-4">
        {devices.map((device) => {
          const isOnline = device.status === "online";
          const isCliOnly = device.status === "cli_open_only";
          const statusLabel = isOnline
            ? "En ligne"
            : isCliOnly
              ? "CLI ouvert seulement"
              : `Hors ligne — vu le ${new Date(device.lastSeenAt).toLocaleString("fr-FR")}`;
          const statusTone = isOnline
            ? "text-success"
            : isCliOnly
              ? "text-info"
              : "text-muted-foreground";

          return (
            <div className="surface-card space-y-4" key={device.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <LaptopIcon className="size-4 text-muted-foreground" />
                    <span className="font-medium">{device.name}</span>
                    <span className={`text-xs font-medium ${statusTone}`}>
                      • {statusLabel}
                    </span>
                    {device.autoApproveMode !== "off" && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                        <ShieldAlertIcon className="size-3" />
                        --{device.autoApproveMode} actif sur l&apos;appareil
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {device.platform}/{device.arch} · CLI v{device.cliVersion} ·
                    Empreinte <code>{device.fingerprintShort}</code>
                  </p>
                </div>

                <Button
                  disabled={busyId === device.id}
                  onClick={() => void handleRevoke(device)}
                  size="sm"
                  variant="outline"
                >
                  <Trash2Icon className="mr-1.5 size-3.5 text-destructive" />
                  Révoquer
                </Button>
              </div>

              {(!device.protocolCompatible || device.updateRecommended) && (
                <div className="surface-muted flex items-start gap-2 text-xs text-warning">
                  <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {device.protocolCompatible
                      ? "Une version plus récente du CLI est disponible. Exécutez « mai update » ou « /update » sur cet appareil."
                      : "Cette version du CLI est trop ancienne pour le protocole distant. Mettez-la à jour avec « mai update » sur l'appareil."}
                  </span>
                </div>
              )}

              {/* Renommage et mode de disponibilité (CLI-D5 / CLI-D6) */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-2">
                  <input
                    aria-label={`Renommer ${device.name}`}
                    className="field-input flex-1 text-xs"
                    onChange={(e) =>
                      setRenameDraftByDevice((prev) => ({
                        ...prev,
                        [device.id]: e.target.value,
                      }))
                    }
                    placeholder="Nouveau nom de l'appareil"
                    type="text"
                    value={renameDraftByDevice[device.id] ?? ""}
                  />
                  <Button
                    disabled={
                      busyId === device.id ||
                      !(renameDraftByDevice[device.id] ?? "").trim()
                    }
                    onClick={() => void handleRename(device.id)}
                    size="sm"
                    variant="outline"
                  >
                    Renommer
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    className="chip text-xs"
                    data-active={
                      device.availabilityMode === "background_service"
                    }
                    disabled={busyId === device.id || !device.serviceInstalled}
                    onClick={() =>
                      void handleAvailabilityChange(
                        device.id,
                        "background_service"
                      )
                    }
                    title={
                      device.serviceInstalled
                        ? "Toujours disponible en arrière-plan"
                        : "Activez d'abord le service d'arrière-plan sur l'appareil"
                    }
                    type="button"
                  >
                    Service d&apos;arrière-plan
                  </button>
                  <button
                    className="chip text-xs"
                    data-active={device.availabilityMode === "cli_open_only"}
                    disabled={busyId === device.id}
                    onClick={() =>
                      void handleAvailabilityChange(device.id, "cli_open_only")
                    }
                    type="button"
                  >
                    CLI ouvert seulement
                  </button>
                </div>
              </div>

              {/* Racines autorisées (CLI-D8) */}
              <div className="space-y-2 border-t border-border/60 pt-3">
                <p className="text-xs font-medium text-foreground">
                  Dossiers autorisés (racines)
                </p>
                {device.roots.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Aucun dossier autorisé. Ajoutez-en un sur l&apos;appareil
                    via <code>mai dossiers ajouter &lt;chemin&gt;</code> ou
                    envoyez une demande ci-dessous (à valider sur
                    l&apos;appareil).
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {device.roots.map((root) => (
                      <li
                        className="flex items-center justify-between gap-2 rounded-lg border border-border/50 px-2.5 py-1.5 text-xs"
                        key={root.id}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          <code className="truncate">{root.canonicalPath}</code>
                          {root.status === "pending_device_approval" && (
                            <span className="text-warning">
                              (En attente de validation sur l&apos;appareil)
                            </span>
                          )}
                        </div>
                        <button
                          aria-label={`Retirer ${root.canonicalPath}`}
                          className="text-muted-foreground hover:text-destructive"
                          disabled={busyId === device.id}
                          onClick={() =>
                            void handleRemoveRoot(device.id, root.id)
                          }
                          type="button"
                        >
                          <Trash2Icon className="size-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    aria-label="Chemin du dossier à demander"
                    className="field-input flex-1 font-mono text-xs"
                    onChange={(e) =>
                      setRootDraftByDevice((prev) => ({
                        ...prev,
                        [device.id]: e.target.value,
                      }))
                    }
                    placeholder="/chemin/vers/mes-projets"
                    type="text"
                    value={rootDraftByDevice[device.id] ?? ""}
                  />
                  <Button
                    disabled={
                      busyId === device.id ||
                      !(rootDraftByDevice[device.id] ?? "").trim()
                    }
                    onClick={() => void handleRequestRoot(device.id)}
                    size="sm"
                    variant="outline"
                  >
                    <PlusIcon className="mr-1 size-3.5" />
                    Demander l&apos;ajout
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
