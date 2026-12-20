"use client";

import {
  HandIcon,
  HistoryIcon,
  LockIcon,
  MonitorIcon,
  PlayIcon,
  RefreshCwIcon,
  SquareIcon,
  TerminalIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ComputerScreenViewer } from "@/components/computer/computer-screen-viewer";
import { ComputerStatusBadge } from "@/components/computer/computer-status-badge";
import { ComputerTerminalView } from "@/components/computer/computer-terminal-view";
import { Button } from "@/components/ui/button";
import { useComputerLive } from "@/hooks/use-computer-live";
import { MAI_UPGRADE_URL } from "@/lib/constants";
import type {
  MayComputerLiveStateDTO,
  MayComputerPublicJournalEntryDTO,
} from "@/lib/may/computer/constants";
import { cn } from "@/lib/utils";

type PanelTab = "screen" | "terminal" | "journal";

function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 Mo";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} Go`;
  return `${Math.round(mb)} Mo`;
}

/**
 * Panneau unifié de visibilité et de prise de contrôle de la VM cloud.
 * Réutilisé dans `MayHubDialog` (section Ordinateur) et dans le panneau latéral
 * droit d'`AgentShell` / `PlanShell`.
 */
export function ComputerWorkspacePanel({
  apiBase = "/api/computer",
  chatId,
  isFree = false,
  onLiveChange,
  readOnly = false,
  variant = "sidebar",
}: {
  apiBase?: "/api/computer" | "/api/may/computer";
  chatId?: string;
  isFree?: boolean;
  onLiveChange?: (live: MayComputerLiveStateDTO | null) => void;
  readOnly?: boolean;
  variant?: "dialog" | "sidebar";
}) {
  const [tab, setTab] = useState<PanelTab>("screen");
  const [journal, setJournal] = useState<MayComputerPublicJournalEntryDTO[]>(
    []
  );
  const [loadingJournal, setLoadingJournal] = useState(false);

  const {
    cancelSession,
    error,
    isBusyAction,
    live,
    loading,
    refresh,
    releaseControl,
    screenUrl,
    sendInput,
    takeControl,
  } = useComputerLive({
    apiBase,
    chatId,
    enabled: !isFree,
    includeTerminal: tab === "terminal",
    panelOpen: true,
    screenActive: tab === "screen",
  });

  useEffect(() => {
    onLiveChange?.(live);
  }, [live, onLiveChange]);

  const loadJournal = useCallback(async () => {
    if (isFree) return;
    setLoadingJournal(true);
    try {
      const res = await fetch(`${apiBase}/journal`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        entries?: MayComputerPublicJournalEntryDTO[];
      };
      setJournal(data.entries ?? []);
    } finally {
      setLoadingJournal(false);
    }
  }, [apiBase, isFree]);

  useEffect(() => {
    if (tab === "journal") {
      void loadJournal();
    }
  }, [loadJournal, tab]);

  if (isFree) {
    return (
      <div className="surface-card space-y-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <LockIcon className="size-4" />
          </span>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-foreground">
              Machine virtuelle cloud
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Observez l&apos;écran en direct, suivez le terminal et reprenez la
              main sur la VM isolée avec les forfaits{" "}
              <strong className="text-foreground">Plus, Pro et Max</strong>.
            </p>
          </div>
        </div>
        <Button asChild size="sm">
          <a href={MAI_UPGRADE_URL}>Voir les forfaits</a>
        </Button>
      </div>
    );
  }

  const hasUserControl =
    live?.controlOwner === "user" && live?.session?.status === "active";
  const canInteract = hasUserControl && !readOnly && Boolean(live?.available);
  const canStop =
    !readOnly &&
    Boolean(
      live?.session?.status === "active" ||
        live?.session?.status === "starting" ||
        live?.queue?.status === "waiting"
    );

  const usedBytes = live?.workspace.usedBytes ?? 0;
  const quotaBytes = live?.workspace.quotaBytes || 1024 * 1024 * 1024;
  const usedPercent = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col gap-3",
        variant === "sidebar" && "h-full"
      )}
    >
      {/* En-tête d'état + contrôles principaux */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ComputerStatusBadge isFree={isFree} live={live} />
            {readOnly ? (
              <span className="rounded-full border border-info/30 bg-info/10 px-2 py-0.5 text-[10.5px] font-medium text-info">
                Lecture seule
              </span>
            ) : null}
          </div>
          {live?.currentActionFr ? (
            <p className="truncate text-[11.5px] text-muted-foreground">
              {live.currentActionFr}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {readOnly ? null : hasUserControl ? (
            <Button
              disabled={isBusyAction}
              onClick={() => void releaseControl()}
              size="sm"
              type="button"
              variant="outline"
            >
              <PlayIcon className="mr-1.5 size-3.5" />
              Rendre la main
            </Button>
          ) : (
            <Button
              disabled={isBusyAction || live?.available === false}
              onClick={() => void takeControl()}
              size="sm"
              type="button"
            >
              <HandIcon className="mr-1.5 size-3.5" />
              Prendre le contrôle
            </Button>
          )}
          {canStop ? (
            <Button
              aria-label="Arrêter la session VM"
              disabled={isBusyAction}
              onClick={() => void cancelSession()}
              size="icon-sm"
              title="Arrêter la session"
              type="button"
              variant="ghost"
            >
              <SquareIcon className="size-3.5 text-destructive" />
            </Button>
          ) : null}
          <Button
            aria-label="Actualiser l'état de la VM"
            disabled={loading}
            onClick={() => void refresh()}
            size="icon-sm"
            title="Actualiser"
            type="button"
            variant="ghost"
          >
            <RefreshCwIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {live?.incidentMessage ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
          {live.incidentMessage}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      {readOnly ? (
        <p className="surface-muted px-3 py-2 text-[11px] text-muted-foreground">
          En mode Plan, la machine virtuelle est consultable en lecture seule.
        </p>
      ) : null}

      {/* Onglets */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          className="chip cursor-pointer gap-1.5 text-xs"
          data-active={tab === "screen" ? "true" : undefined}
          onClick={() => setTab("screen")}
          type="button"
        >
          <MonitorIcon className="size-3.5" />
          Écran
        </button>
        <button
          className="chip cursor-pointer gap-1.5 text-xs"
          data-active={tab === "terminal" ? "true" : undefined}
          onClick={() => setTab("terminal")}
          type="button"
        >
          <TerminalIcon className="size-3.5" />
          Terminal
        </button>
        <button
          className="chip cursor-pointer gap-1.5 text-xs"
          data-active={tab === "journal" ? "true" : undefined}
          onClick={() => setTab("journal")}
          type="button"
        >
          <HistoryIcon className="size-3.5" />
          Journal
        </button>
      </div>

      {/* Contenu actif */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {tab === "screen" ? (
          <ComputerScreenViewer
            canInteract={canInteract}
            live={live}
            onInput={sendInput}
            onOpenTerminalTab={() => setTab("terminal")}
            screenUrl={screenUrl}
          />
        ) : tab === "terminal" ? (
          <ComputerTerminalView
            canInteract={canInteract}
            onInput={sendInput}
            readOnly={readOnly}
            terminalTail={live?.terminalTail ?? null}
          />
        ) : (
          <div className="space-y-2">
            {loadingJournal ? (
              <div className="h-20 animate-pulse rounded-xl bg-muted/40" />
            ) : journal.length === 0 ? (
              <p className="surface-muted py-6 text-center text-xs text-muted-foreground">
                Aucune action enregistrée dans le journal récent (7 jours).
              </p>
            ) : (
              journal.map((entry) => (
                <div
                  className="rounded-xl border border-border/50 bg-card/60 px-3 py-2 text-xs"
                  key={entry.id}
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                    <span>{entry.visitedSite ?? entry.stepType}</span>
                    <span>
                      {new Date(entry.createdAt).toLocaleString("fr-FR", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-foreground">{entry.summaryFr}</p>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Pied : espace personnel 1 Go + lien réglages */}
      <div className="shrink-0 space-y-1.5 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground">
        <div className="flex items-center justify-between gap-2">
          <span>
            Espace : {formatBytesShort(usedBytes)} /{" "}
            {formatBytesShort(quotaBytes)}
          </span>
          <Link
            className="underline-offset-2 hover:text-foreground hover:underline"
            href="/settings?tab=computer"
          >
            Fichiers &amp; réglages
          </Link>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              usedPercent >= 90
                ? "bg-destructive"
                : usedPercent >= 75
                  ? "bg-warning"
                  : "bg-foreground/70"
            )}
            style={{ width: `${usedPercent}%` }}
          />
        </div>
      </div>
    </div>
  );
}
