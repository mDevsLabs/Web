"use client";

import {
  ActivityIcon,
  AlertTriangleIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  FolderIcon,
  FolderSearchIcon,
  LaptopIcon,
  Loader2Icon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "@mdevs/icons";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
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

type DirectoryCandidate = {
  name: string;
  path: string;
};

type DirectoryBrowseState = {
  base: string;
  directories: DirectoryCandidate[];
  error: string | null;
  home: string | null;
  loading: boolean;
  mode: "live" | "suggestions";
  open: boolean;
  parent: string | null;
  query: string;
  truncated: boolean;
};

type DeviceDiagnosticsState = {
  loading: boolean;
  open: boolean;
  error: string | null;
  health?: {
    ok: boolean;
    latencyMs: number | null;
    activeRunCount?: number;
    activeSessionCount?: number;
    uptimeSeconds?: number | null;
    error?: string;
  };
  linkedChats?: Array<{
    id: string;
    title: string;
    mode: string;
    directory: string | null;
    lastMessageAt: string;
  }>;
  recentAudits?: Array<{
    id: string;
    action: string;
    result: string;
    surface: string;
    createdAt: string;
  }>;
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
  const [rootFilterByDevice, setRootFilterByDevice] = useState<
    Record<string, string>
  >({});
  const [renameDraftByDevice, setRenameDraftByDevice] = useState<
    Record<string, string>
  >({});
  const [browserByDevice, setBrowserByDevice] = useState<
    Record<string, DirectoryBrowseState>
  >({});
  const [diagnosticsByDevice, setDiagnosticsByDevice] = useState<
    Record<string, DeviceDiagnosticsState>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const runDiagnostics = useCallback(async (deviceId: string) => {
    setDiagnosticsByDevice((prev) => ({
      ...prev,
      [deviceId]: {
        ...(prev[deviceId] ?? { error: null, loading: true, open: true }),
        error: null,
        loading: true,
        open: true,
      },
    }));
    try {
      const res = await fetch(
        `/api/code/devices/${encodeURIComponent(deviceId)}/diagnostics`,
        { cache: "no-store" }
      );
      const payload = (await res.json().catch(() => ({}))) as {
        health?: DeviceDiagnosticsState["health"];
        linkedChats?: DeviceDiagnosticsState["linkedChats"];
        message?: string;
        recentAudits?: DeviceDiagnosticsState["recentAudits"];
      };
      if (!res.ok) {
        setDiagnosticsByDevice((prev) => ({
          ...prev,
          [deviceId]: {
            error:
              payload.message ?? "Impossible de diagnostiquer cet appareil.",
            loading: false,
            open: true,
          },
        }));
        return;
      }
      setDiagnosticsByDevice((prev) => ({
        ...prev,
        [deviceId]: {
          error: null,
          health: payload.health,
          linkedChats: payload.linkedChats ?? [],
          loading: false,
          open: true,
          recentAudits: payload.recentAudits ?? [],
        },
      }));
    } catch {
      setDiagnosticsByDevice((prev) => ({
        ...prev,
        [deviceId]: {
          error: "Erreur réseau lors du diagnostic de l'appareil.",
          loading: false,
          open: true,
        },
      }));
    }
  }, []);

  const devices = data?.devices ?? [];
  const limit = data?.limit ?? 5;

  const fetchDirectories = useCallback(
    async (deviceId: string, base = "", query = "") => {
      setBrowserByDevice((prev) => ({
        ...prev,
        [deviceId]: {
          base: prev[deviceId]?.base ?? base,
          directories: prev[deviceId]?.directories ?? [],
          error: null,
          home: prev[deviceId]?.home ?? null,
          loading: true,
          mode: prev[deviceId]?.mode ?? "suggestions",
          open: true,
          parent: prev[deviceId]?.parent ?? null,
          query,
          truncated: false,
        },
      }));

      try {
        const qs = new URLSearchParams();
        if (base) qs.set("base", base);
        if (query.trim()) qs.set("q", query.trim());
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        const res = await fetch(
          `/api/code/devices/${encodeURIComponent(deviceId)}/directories${suffix}`
        );
        const payload = (await res.json().catch(() => ({}))) as {
          base?: string;
          directories?: DirectoryCandidate[];
          home?: string | null;
          message?: string;
          mode?: "live" | "suggestions";
          parent?: string | null;
          truncated?: boolean;
        };
        if (!res.ok) {
          setBrowserByDevice((prev) => ({
            ...prev,
            [deviceId]: {
              ...(prev[deviceId] ?? {
                base,
                directories: [],
                home: null,
                mode: "suggestions" as const,
                parent: null,
                query,
                truncated: false,
              }),
              error:
                payload.message ??
                "Impossible de parcourir les dossiers de cet appareil.",
              loading: false,
              open: true,
            },
          }));
          return;
        }
        setBrowserByDevice((prev) => ({
          ...prev,
          [deviceId]: {
            base: payload.base ?? base,
            directories: Array.isArray(payload.directories)
              ? payload.directories
              : [],
            error: null,
            home: payload.home ?? null,
            loading: false,
            mode: payload.mode === "live" ? "live" : "suggestions",
            open: true,
            parent: payload.parent ?? null,
            query,
            truncated: Boolean(payload.truncated),
          },
        }));
      } catch {
        setBrowserByDevice((prev) => ({
          ...prev,
          [deviceId]: {
            ...(prev[deviceId] ?? {
              base,
              directories: [],
              home: null,
              mode: "suggestions" as const,
              parent: null,
              query,
              truncated: false,
            }),
            error: "Erreur réseau lors de la recherche de dossiers.",
            loading: false,
            open: true,
          },
        }));
      }
    },
    []
  );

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
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!res.ok) {
        toast.error(payload.message ?? "Impossible de renommer cet appareil.");
        return;
      }
      toast.success(`Appareil renommé en « ${nextName} ».`);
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
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!res.ok) {
        toast.error(
          payload.message ?? "Impossible de modifier le mode de disponibilité."
        );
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

  async function handleRequestRoot(deviceId: string, explicitPath?: string) {
    const rawPath = (explicitPath ?? rootDraftByDevice[deviceId] ?? "").trim();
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

  async function handleCopyValidationCommand(rootId: string) {
    const cmd = `mai dossiers valider ${rootId}`;
    try {
      await navigator.clipboard.writeText(cmd);
      toast.success("Commande de validation copiée.");
    } catch {
      toast.info(`Exécutez sur l'appareil : ${cmd}`);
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
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void handleApproveBrowserLogin();
          }}
        >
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
            size="sm"
            type="submit"
          >
            <CheckIcon className="mr-1.5 size-3.5" />
            Approuver la connexion
          </Button>
        </form>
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

          const rootFilter = (rootFilterByDevice[device.id] ?? "")
            .trim()
            .toLowerCase();
          const visibleRoots = rootFilter
            ? device.roots.filter((r) =>
                r.canonicalPath.toLowerCase().includes(rootFilter)
              )
            : device.roots;
          const dirBrowser = browserByDevice[device.id];
          const diag = diagnosticsByDevice[device.id];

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

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    disabled={diag?.loading}
                    onClick={() => void runDiagnostics(device.id)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {diag?.loading ? (
                      <Loader2Icon className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <ActivityIcon className="mr-1.5 size-3.5" />
                    )}
                    Tester la connexion
                  </Button>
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
              </div>

              {diag?.open ? (
                <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      Diagnostics tunnel &amp; activité récente
                    </span>
                    <button
                      className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                      onClick={() =>
                        setDiagnosticsByDevice((prev) => ({
                          ...prev,
                          [device.id]: { ...diag, open: false },
                        }))
                      }
                      type="button"
                    >
                      Fermer
                    </button>
                  </div>

                  {diag.loading ? (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Loader2Icon className="size-3.5 animate-spin" />
                      Test de latence via le tunnel sécurisé…
                    </div>
                  ) : diag.error ? (
                    <p className="text-destructive">{diag.error}</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-medium ${
                            diag.health?.ok
                              ? "bg-success/15 text-success"
                              : "bg-warning/15 text-warning"
                          }`}
                        >
                          {diag.health?.ok
                            ? `Tunnel joignable (${diag.health.latencyMs ?? 0} ms)`
                            : (diag.health?.error ?? "Hors ligne")}
                        </span>
                        {diag.health?.ok ? (
                          <>
                            <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                              {diag.health.activeRunCount ?? 0} run(s) actif(s)
                            </span>
                            <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                              {diag.health.activeSessionCount ?? 0} session(s)
                            </span>
                            {diag.health.uptimeSeconds !== null &&
                            diag.health.uptimeSeconds !== undefined ? (
                              <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                                Uptime :{" "}
                                {Math.floor(diag.health.uptimeSeconds / 60)} min
                              </span>
                            ) : null}
                          </>
                        ) : null}
                      </div>

                      {diag.linkedChats && diag.linkedChats.length > 0 ? (
                        <div className="space-y-1">
                          <p className="text-[11px] font-medium text-muted-foreground">
                            Conversations liées à cet appareil
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {diag.linkedChats.map((c) => (
                              <Link
                                className="chip text-[11px]"
                                href={`/chat/${c.id}`}
                                key={c.id}
                              >
                                {c.title}
                              </Link>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {diag.recentAudits && diag.recentAudits.length > 0 ? (
                        <div className="space-y-1">
                          <p className="text-[11px] font-medium text-muted-foreground">
                            Dernières actions relayées
                          </p>
                          <ul className="max-h-28 space-y-1 overflow-y-auto font-mono text-[11px] text-muted-foreground">
                            {diag.recentAudits.slice(0, 6).map((audit) => (
                              <li
                                className="flex items-center justify-between gap-2"
                                key={audit.id}
                              >
                                <span className="truncate">{audit.action}</span>
                                <span className="shrink-0">
                                  {audit.result} ·{" "}
                                  {new Date(audit.createdAt).toLocaleTimeString(
                                    "fr-FR"
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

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
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRename(device.id);
                  }}
                >
                  <input
                    aria-label={`Renommer ${device.name}`}
                    className="field-input flex-1 text-xs"
                    maxLength={80}
                    onChange={(e) =>
                      setRenameDraftByDevice((prev) => ({
                        ...prev,
                        [device.id]: e.target.value,
                      }))
                    }
                    placeholder={`Nouveau nom (actuel : ${device.name})`}
                    type="text"
                    value={renameDraftByDevice[device.id] ?? ""}
                  />
                  <Button
                    disabled={
                      busyId === device.id ||
                      !(renameDraftByDevice[device.id] ?? "").trim()
                    }
                    size="sm"
                    type="submit"
                    variant="outline"
                  >
                    Renommer
                  </Button>
                </form>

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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-foreground">
                    Dossiers autorisés (racines)
                  </p>
                  {device.roots.length > 2 && (
                    <div className="relative">
                      <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
                      <input
                        aria-label="Filtrer les dossiers autorisés"
                        className="field-input h-7 w-48 pl-7 text-xs"
                        onChange={(e) =>
                          setRootFilterByDevice((prev) => ({
                            ...prev,
                            [device.id]: e.target.value,
                          }))
                        }
                        placeholder="Filtrer les racines…"
                        type="search"
                        value={rootFilterByDevice[device.id] ?? ""}
                      />
                    </div>
                  )}
                </div>

                {device.roots.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Aucun dossier autorisé. Ajoutez-en un sur l&apos;appareil
                    via <code>mai dossiers ajouter &lt;chemin&gt;</code> ou{" "}
                    <code>mai dossiers chercher</code>, ou parcourez/demandez un
                    dossier ci-dessous (à valider sur l&apos;appareil).
                  </p>
                ) : visibleRoots.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Aucun dossier autorisé ne correspond à « {rootFilter} ».
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {visibleRoots.map((root) => (
                      <li
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 px-2.5 py-1.5 text-xs"
                        key={root.id}
                      >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          <code className="truncate">{root.canonicalPath}</code>
                          {root.status === "pending_device_approval" && (
                            <span className="text-warning">
                              (En attente de validation sur l&apos;appareil)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {root.status === "pending_device_approval" && (
                            <button
                              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/60 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                              onClick={() =>
                                void handleCopyValidationCommand(root.id)
                              }
                              title={`Copier « mai dossiers valider ${root.id} »`}
                              type="button"
                            >
                              <CopyIcon className="size-3" />
                              Copier la commande
                            </button>
                          )}
                          <button
                            aria-label={`Retirer ${root.canonicalPath}`}
                            className="cursor-pointer text-muted-foreground hover:text-destructive"
                            disabled={busyId === device.id}
                            onClick={() =>
                              void handleRemoveRoot(device.id, root.id)
                            }
                            type="button"
                          >
                            <Trash2Icon className="size-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <form
                  className="flex flex-wrap items-center gap-2 pt-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRequestRoot(device.id);
                  }}
                >
                  <input
                    aria-label="Chemin du dossier à demander"
                    className="field-input min-w-48 flex-1 font-mono text-xs"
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
                    disabled={busyId === device.id}
                    onClick={() => {
                      if (dirBrowser?.open) {
                        setBrowserByDevice((prev) => ({
                          ...prev,
                          [device.id]: { ...dirBrowser, open: false },
                        }));
                      } else {
                        void fetchDirectories(
                          device.id,
                          (rootDraftByDevice[device.id] ?? "").trim(),
                          ""
                        );
                      }
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <FolderSearchIcon className="mr-1.5 size-3.5" />
                    {dirBrowser?.open ? "Fermer" : "Parcourir"}
                  </Button>
                  <Button
                    disabled={
                      busyId === device.id ||
                      !(rootDraftByDevice[device.id] ?? "").trim()
                    }
                    size="sm"
                    type="submit"
                    variant="outline"
                  >
                    <PlusIcon className="mr-1 size-3.5" />
                    Demander l&apos;ajout
                  </Button>
                </form>

                {/* Explorateur / recherche de dossiers de l'appareil */}
                {dirBrowser?.open && (
                  <div className="space-y-2.5 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <FolderSearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="font-medium text-foreground">
                          {dirBrowser.mode === "live"
                            ? "Dossiers sur l'appareil"
                            : "Suggestions de dossiers (appareil hors ligne)"}
                        </span>
                        {dirBrowser.base && (
                          <code className="max-w-56 truncate text-muted-foreground">
                            {dirBrowser.base}
                          </code>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {dirBrowser.parent && dirBrowser.mode === "live" && (
                          <Button
                            disabled={dirBrowser.loading}
                            onClick={() =>
                              void fetchDirectories(
                                device.id,
                                dirBrowser.parent ?? "",
                                ""
                              )
                            }
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            <ArrowUpIcon className="mr-1 size-3" />
                            Parent
                          </Button>
                        )}
                        {dirBrowser.base && dirBrowser.mode === "live" && (
                          <Button
                            disabled={busyId === device.id}
                            onClick={() => {
                              setRootDraftByDevice((prev) => ({
                                ...prev,
                                [device.id]: dirBrowser.base,
                              }));
                              void handleRequestRoot(
                                device.id,
                                dirBrowser.base
                              );
                            }}
                            size="sm"
                            type="button"
                          >
                            Demander ce dossier
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                          aria-label="Rechercher un dossier sur l'appareil"
                          className="field-input w-full pl-8 text-xs"
                          onChange={(e) => {
                            const nextQ = e.target.value;
                            void fetchDirectories(
                              device.id,
                              dirBrowser.base,
                              nextQ
                            );
                          }}
                          placeholder="Rechercher un dossier…"
                          type="search"
                          value={dirBrowser.query}
                        />
                      </div>
                    </div>

                    {dirBrowser.error && (
                      <p className="text-destructive">{dirBrowser.error}</p>
                    )}

                    {dirBrowser.loading ? (
                      <div className="flex items-center gap-2 py-2 text-muted-foreground">
                        <Loader2Icon className="size-3.5 animate-spin" />
                        Recherche des dossiers…
                      </div>
                    ) : dirBrowser.directories.length === 0 ? (
                      <p className="py-1 text-muted-foreground">
                        {dirBrowser.mode === "live"
                          ? "Aucun sous-dossier visible dans ce répertoire."
                          : "Appareil hors ligne : saisissez un chemin ci-dessus ou lancez « mai dossiers chercher » directement sur l'appareil."}
                      </p>
                    ) : (
                      <ul className="max-h-52 space-y-1 overflow-y-auto">
                        {dirBrowser.directories.map((entry) => (
                          <li
                            className="flex items-center justify-between gap-2 rounded-lg border border-border/40 bg-background/70 px-2.5 py-1.5"
                            key={entry.path}
                          >
                            <button
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left hover:text-foreground"
                              onClick={() => {
                                if (dirBrowser.mode === "live") {
                                  void fetchDirectories(
                                    device.id,
                                    entry.path,
                                    ""
                                  );
                                } else {
                                  setRootDraftByDevice((prev) => ({
                                    ...prev,
                                    [device.id]: entry.path,
                                  }));
                                }
                              }}
                              type="button"
                            >
                              <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="truncate font-mono">
                                {dirBrowser.mode === "live"
                                  ? `${entry.name}/`
                                  : entry.path}
                              </span>
                            </button>
                            <Button
                              disabled={busyId === device.id}
                              onClick={() => {
                                setRootDraftByDevice((prev) => ({
                                  ...prev,
                                  [device.id]: entry.path,
                                }));
                                void handleRequestRoot(device.id, entry.path);
                              }}
                              size="sm"
                              type="button"
                              variant="outline"
                            >
                              Choisir
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}

                    {dirBrowser.truncated && (
                      <p className="text-[11px] text-muted-foreground">
                        Affichage limité aux 100 premiers dossiers. Affinez la
                        recherche ci-dessus.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
