"use client";

import { Download, MonitorIcon, RefreshCwIcon } from "@mdevs/icons";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useMayDisplayName } from "@/hooks/use-may-display-name";
import { useTier } from "@/hooks/use-tier";
import { MAI_UPGRADE_URL } from "@/lib/constants";
import type {
  MayComputerPublicFileDTO,
  MayComputerPublicJournalEntryDTO,
  MayComputerPublicStatusDTO,
} from "@/lib/may/computer/constants";

/**
 * Onglet « Machine virtuelle » des Paramètres (/settings?tab=computer).
 *
 * Centralise la gestion de l'unique espace cloud isolé (1 Go, 7 jours, même
 * journal) partagé entre May, Agent et Plan. Strictement réservé aux forfaits
 * Plus, Pro et Max (paywall identique à Agent et May sur Free).
 */
export function ComputerTab() {
  const { isFree } = useTier();
  const assistantName = useMayDisplayName();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<MayComputerPublicStatusDTO | null>(null);
  const [files, setFiles] = useState<MayComputerPublicFileDTO[]>([]);
  const [journal, setJournal] = useState<MayComputerPublicJournalEntryDTO[]>(
    []
  );
  const [exportingBrowser, setExportingBrowser] = useState(false);

  const loadAll = useCallback(async () => {
    if (isFree) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [statusRes, filesRes, journalRes] = await Promise.all([
        fetch("/api/computer", { cache: "no-store" }).catch(() => null),
        fetch("/api/computer/files", { cache: "no-store" }).catch(() => null),
        fetch("/api/computer/journal", { cache: "no-store" }).catch(() => null),
      ]);
      if (statusRes?.ok) {
        setStatus((await statusRes.json()) as MayComputerPublicStatusDTO);
      }
      if (filesRes?.ok) {
        const d = (await filesRes.json()) as {
          files: MayComputerPublicFileDTO[];
        };
        setFiles(d.files ?? []);
      }
      if (journalRes?.ok) {
        const d = (await journalRes.json()) as {
          entries: MayComputerPublicJournalEntryDTO[];
        };
        setJournal(d.entries ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [isFree]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleExportBrowserData = async () => {
    setExportingBrowser(true);
    try {
      const res = await fetch("/api/computer/browser-data/export", {
        method: "POST",
      });
      if (!res.ok) {
        toast.error("Impossible d'exporter les données du navigateur Cloud.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mai-navigateur-cloud-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Export du navigateur Cloud téléchargé.");
    } catch {
      toast.error("L'export du navigateur Cloud a échoué.");
    } finally {
      setExportingBrowser(false);
    }
  };

  if (isFree) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-6 py-6">
        <section
          className="surface-card space-y-4 scroll-mt-6"
          id="computer-status"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
              <MonitorIcon className="size-4" />
            </span>
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Machine virtuelle</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                La machine virtuelle cloud partagée (navigateur public isolé,
                terminal Linux, espace de fichiers temporaires 1 Go / 7 jours)
                est réservée aux forfaits <strong>Plus</strong>,{" "}
                <strong>Pro</strong> et <strong>Max</strong> — utilisée par{" "}
                {assistantName}, Agent et en lecture seule dans Plan.
              </p>
            </div>
          </div>
          <div className="surface-muted flex flex-wrap items-center justify-between gap-3 p-3">
            <p className="text-xs text-muted-foreground">
              Passez à un forfait supérieur pour activer la machine virtuelle.
            </p>
            <Button asChild size="sm">
              <a href={MAI_UPGRADE_URL}>Voir les forfaits</a>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 py-6">
      <section
        className="surface-card space-y-4 scroll-mt-6"
        id="computer-status"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Machine virtuelle</h2>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Espace cloud isolé partagé entre{" "}
              <Link className="underline underline-offset-2" href="/may">
                {assistantName}
              </Link>
              ,{" "}
              <Link
                className="underline underline-offset-2"
                href="/settings?tab=agent"
              >
                Agent
              </Link>{" "}
              et <strong>Plan</strong> (lecture seule). Limites : 1 Go par
              compte, conservation 7 jours, commandes 5 min max, navigation
              publique uniquement.
            </p>
          </div>
          <Button
            disabled={loading}
            onClick={() => void loadAll()}
            size="sm"
            type="button"
            variant="outline"
          >
            <RefreshCwIcon className="mr-1.5 size-3.5" />
            Actualiser
          </Button>
        </div>

        {loading && !status ? (
          <p className="text-xs text-muted-foreground">
            Chargement de l&apos;état de la machine virtuelle…
          </p>
        ) : null}

        {status?.incidentMessage ? (
          <div className="surface-muted border-warning/40 bg-warning/10 p-3 text-xs text-warning">
            {status.incidentMessage}
          </div>
        ) : status ? (
          <div className="surface-muted flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
            <span className="font-medium text-foreground">
              {status.available ? "Disponible" : "Momentanément indisponible"}
            </span>
            <span className="text-muted-foreground">
              {status.session?.status === "active"
                ? "Session active"
                : status.queue?.status === "waiting"
                  ? `En file d'attente (position ${status.queue.position})`
                  : status.vmStatus === "running"
                    ? "Allumée (prête)"
                    : status.vmStatus === "starting"
                      ? "Démarrage en cours…"
                      : status.vmStatus === "stopping"
                        ? "Arrêt en cours…"
                        : status.vmStatus === "suspended" ||
                            status.vmStatus === "stopped"
                          ? "En veille (démarrage à la demande)"
                          : status.available
                            ? "Disponible"
                            : "Hors ligne"}
            </span>
          </div>
        ) : null}

        {status ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span>
                Espace utilisé :{" "}
                {(status.workspace.usedBytes / (1024 * 1024)).toFixed(1)} Mo / 1
                Go
              </span>
              <span className="text-muted-foreground">
                {status.workspace.fileCount} fichier(s)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (status.workspace.usedBytes /
                        Math.max(1, status.workspace.quotaBytes)) *
                        100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        ) : null}
      </section>

      <section
        className="surface-card space-y-3 scroll-mt-6"
        id="computer-files"
      >
        <h3 className="text-sm font-semibold">
          Fichiers temporaires (conservation 7 jours)
        </h3>
        {files.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucun fichier présent dans l&apos;espace de la machine virtuelle.
          </p>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {files.map((file) => (
              <div
                className="flex items-center justify-between gap-3 rounded-xl border border-border/60 p-2.5 text-xs"
                key={file.id}
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate font-medium text-foreground">
                    {file.path}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {(file.sizeBytes / 1024).toFixed(1)} Ko · expire le{" "}
                    {new Date(file.expiresAt).toLocaleDateString("fr-FR")}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline">
                  <a
                    download
                    href={`/api/computer/files/${encodeURIComponent(file.id)}/download`}
                  >
                    <Download className="mr-1 size-3.5" />
                    Télécharger
                  </a>
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section
        className="surface-card space-y-3 scroll-mt-6"
        id="computer-journal"
      >
        <h3 className="text-sm font-semibold">
          Journal des 7 derniers jours (lecture seule)
        </h3>
        {journal.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Aucune activité enregistrée sur les 7 derniers jours.
          </p>
        ) : (
          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {journal.slice(0, 60).map((entry) => (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 px-3 py-2 text-xs"
                key={entry.id}
              >
                <div className="min-w-0">
                  <p className="text-foreground">{entry.summaryFr}</p>
                  {entry.visitedSite ? (
                    <p className="text-[11px] text-info">
                      Site consulté : {entry.visitedSite}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {new Date(entry.createdAt).toLocaleString("fr-FR", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section
        className="surface-card space-y-3 scroll-mt-6"
        id="computer-browser-data"
      >
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Données du navigateur Cloud</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Le navigateur fonctionne en profil éphémère : les cookies et
            sessions sont détruits après chaque action. Exportez ou supprimez
            ici l&apos;historique de navigation (7 jours) et les fichiers
            téléchargés depuis le web sans affecter le reste de votre machine
            virtuelle.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={exportingBrowser}
            onClick={() => void handleExportBrowserData()}
            size="sm"
            type="button"
            variant="outline"
          >
            <Download className="mr-1.5 size-3.5" />
            {exportingBrowser ? "Export…" : "Exporter les données (JSON)"}
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/settings?tab=data#data-browser">
              Supprimer dans Gestion des données
            </Link>
          </Button>
        </div>
      </section>

      <section
        className="surface-card flex flex-wrap items-center justify-between gap-3 scroll-mt-6"
        id="computer-erase"
      >
        <p className="text-xs text-muted-foreground">
          L&apos;effacement complet de la machine virtuelle est désormais
          regroupé dans <strong>Gestion des données</strong>.
        </p>
        <Button asChild size="sm" variant="outline">
          <Link href="/settings?tab=data#data-vm">
            Ouvrir Gestion des données
          </Link>
        </Button>
      </section>
    </div>
  );
}
