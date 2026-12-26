"use client";

import {
  ArrowLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  PinIcon,
  SearchIcon,
  SettingsIcon,
  Volume2Icon,
} from "@mdevs/icons";
import Link from "next/link";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { MayAvatar } from "@/components/may/may-avatar";
import type {
  MayComputerStatusState,
  MayStatusIndicator,
  MayThreadPayload,
} from "@/components/may/may-shell-types";
import { Button } from "@/components/ui/button";
import type { MayThreadFilter } from "@/lib/may/contracts";
import { cn } from "@/lib/utils";

/**
 * En-tête flottant et barre de filtres du fil May.
 */

const THREAD_FILTERS: readonly { id: MayThreadFilter; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "briefings", label: "Briefings" },
  { id: "tasks", label: "Tâches" },
  { id: "approvals", label: "Approbations" },
  { id: "files", label: "Fichiers" },
  { id: "favorites", label: "Favoris" },
];

export function MayShellHeader({
  assistantName,
  computerStatus,
  isFrozen,
  onExportMay,
  onOpenHub,
  onTogglePanel,
  panelMode,
  quota,
  showLiveLabel,
  statusIndicator,
  urgentUnreadCount,
}: {
  assistantName: string;
  computerStatus: MayComputerStatusState;
  isFrozen: boolean;
  onExportMay: () => void;
  onOpenHub: () => void;
  onTogglePanel: (mode: "search" | "pins" | "voice") => void;
  panelMode: "search" | "pins" | "voice" | null;
  quota: MayThreadPayload["quota"];
  showLiveLabel: boolean;
  statusIndicator: MayStatusIndicator | null;
  urgentUnreadCount: number;
}) {
  return (
    <header className="relative z-30 flex min-h-[calc(env(safe-area-inset-top)+5.25rem)] shrink-0 items-center justify-between gap-2 bg-background/85 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 backdrop-blur-md md:px-5">
      <div className="flex items-center">
        <Button
          aria-label="Retourner à Chat"
          asChild
          className="size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md"
          size="icon-sm"
          title="Retour à mAI"
          variant="ghost"
        >
          <Link href="/">
            <ArrowLeftIcon className="size-4" />
          </Link>
        </Button>
      </div>

      <button
        className="group absolute left-1/2 top-[calc(env(safe-area-inset-top)+0.45rem)] flex -translate-x-1/2 cursor-pointer flex-col items-center"
        onClick={onOpenHub}
        title={
          statusIndicator?.label
            ? `${assistantName} — ${statusIndicator.label} (ouvrir le menu ${assistantName})`
            : `Ouvrir le menu ${assistantName}`
        }
        type="button"
      >
        <MayAvatar
          alt={assistantName}
          className="size-10 drop-shadow-xs"
          interactive
          mood={statusIndicator?.mood}
          state={statusIndicator?.avatarState ?? "idle"}
          variant="header"
        />
        <span className="-mt-1.5 inline-flex items-center gap-1 rounded-full border border-border/60 bg-card/95 px-2.5 py-0.5 text-xs font-semibold leading-none text-foreground shadow-[var(--shadow-composer)] backdrop-blur-md transition-colors group-hover:bg-muted/80">
          {statusIndicator ? (
            <span
              aria-hidden
              className={cn(
                "inline-block size-1.5 shrink-0 rounded-full",
                statusIndicator.dot
              )}
            />
          ) : null}
          <span className="max-w-[160px] truncate">{assistantName}</span>
          <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </span>
        {statusIndicator &&
        (showLiveLabel ||
          computerStatus.active ||
          Boolean(computerStatus.queuePosition)) ? (
          <span
            aria-live="polite"
            className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-medium leading-none text-muted-foreground"
          >
            <span
              aria-hidden
              className={cn(
                "inline-block size-1.5 shrink-0 rounded-full",
                statusIndicator.dot
              )}
            />
            <Shimmer as="span" duration={1.4}>
              {statusIndicator.label}
            </Shimmer>
          </span>
        ) : null}
      </button>

      <div className="flex items-center gap-1">
        {quota.percent >= quota.alertPercent ? (
          <Link
            className={cn(
              "mr-1 hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors sm:inline-flex",
              quota.exhausted
                ? "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15"
                : "border-warning/40 bg-warning/10 text-warning hover:bg-warning/15"
            )}
            href="/settings?tab=may"
            title="Consulter l'usage hebdomadaire"
          >
            <span>Quota {quota.percent}%</span>
          </Link>
        ) : null}
        {isFrozen ? (
          <Button
            onClick={onExportMay}
            size="sm"
            type="button"
            variant="outline"
          >
            <DownloadIcon className="mr-1.5 size-3.5" />
            Exporter
          </Button>
        ) : null}
        <Button
          aria-label="Rechercher dans le fil May"
          className={cn(
            "size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90",
            panelMode === "search" && "bg-muted text-foreground"
          )}
          onClick={() => onTogglePanel("search")}
          size="icon-sm"
          title="Rechercher"
          type="button"
          variant="ghost"
        >
          <SearchIcon className="size-4" />
        </Button>
        <Button
          aria-label="Afficher les épingles et favoris"
          className={cn(
            "size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90",
            panelMode === "pins" && "bg-muted text-foreground"
          )}
          onClick={() => onTogglePanel("pins")}
          size="icon-sm"
          title="Épingles et favoris"
          type="button"
          variant="ghost"
        >
          <PinIcon className="size-4" />
        </Button>
        <Button
          aria-label="Paramètres Voix de May"
          className={cn(
            "size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90",
            panelMode === "voice" && "bg-muted text-foreground"
          )}
          onClick={() => onTogglePanel("voice")}
          size="icon-sm"
          title="Paramètres Voix"
          type="button"
          variant="ghost"
        >
          <Volume2Icon className="size-4" />
        </Button>
        <Button
          aria-label="Paramètres de May"
          asChild
          className="relative size-9 rounded-full border border-border/50 bg-card/85 shadow-[var(--shadow-composer)] backdrop-blur-md transition-transform active:scale-90"
          size="icon-sm"
          title="Paramètres May"
          variant="ghost"
        >
          <Link href="/settings?tab=may">
            <SettingsIcon className="size-4" />
            {urgentUnreadCount > 0 ? (
              <span
                aria-label={`${urgentUnreadCount} alerte(s) urgente(s)`}
                className="absolute right-1.5 top-1.5 inline-block size-1.5 rounded-full bg-destructive"
              />
            ) : null}
          </Link>
        </Button>
      </div>
    </header>
  );
}

export function MayShellFilterBar({
  onChange,
  threadFilter,
}: {
  onChange: (filter: MayThreadFilter) => void;
  threadFilter: MayThreadFilter;
}) {
  return (
    <div className="shrink-0 border-b border-border/40 bg-background/75 px-3 py-1.5 backdrop-blur-sm md:px-5">
      <div className="no-scrollbar mx-auto flex max-w-3xl items-center gap-1.5 overflow-x-auto">
        {THREAD_FILTERS.map((f) => (
          <button
            className="chip shrink-0 cursor-pointer px-2.5 py-0.5 text-[11px]"
            data-active={threadFilter === f.id ? "true" : undefined}
            key={f.id}
            onClick={() => onChange(f.id)}
            type="button"
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
