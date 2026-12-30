"use client";

import {
  CalendarIcon,
  DownloadIcon,
  ExternalLinkIcon,
  SettingsIcon,
  StarIcon,
  TrashIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAY_PROACTIVITY_LABELS,
  MAY_REACTIONS_MODE_LABELS,
  MAY_TONE_LABELS,
  type MaySettingsDTO,
} from "@/lib/may/contracts";
import { cn } from "@/lib/utils";
import type { PinItem, SearchHit } from "./types";

/**
 * Section « Recherche » du hub May : plein texte et saut rapide à une date.
 */
export function MayHubSearchSection({
  assistantName,
  onCloseDialog,
  onJumpToDate,
  onJumpToMessage,
}: {
  assistantName: string;
  onCloseDialog: () => void;
  onJumpToDate: (date: string) => void;
  onJumpToMessage: (messageId: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [jumpDate, setJumpDate] = useState("");

  const runSearch = useCallback(async () => {
    const clean = searchQuery.trim();
    if (!clean) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(
        `/api/may/messages/search?q=${encodeURIComponent(clean)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { results?: SearchHit[] };
      setSearchHits(data.results ?? []);
    } finally {
      setSearching(false);
    }
  }, [searchQuery]);

  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
      >
        <Input
          className="field-input flex-1 text-sm"
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={`Rechercher dans tout le fil ${assistantName}…`}
          value={searchQuery}
        />
        <Button disabled={searching} size="sm" type="submit">
          Chercher
        </Button>
      </form>
      <div className="flex items-center gap-2 border-b border-border/50 pb-3">
        <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
        <input
          aria-label="Aller à une date"
          className="field-input h-8 flex-1 text-xs"
          onChange={(e) => setJumpDate(e.target.value)}
          type="date"
          value={jumpDate}
        />
        <Button
          disabled={!jumpDate}
          onClick={() => {
            if (jumpDate) {
              onCloseDialog();
              onJumpToDate(jumpDate);
            }
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          Aller
        </Button>
      </div>
      <div className="space-y-2">
        {searching ? (
          <div className="h-16 animate-pulse rounded-xl bg-muted/40" />
        ) : searchHits.length === 0 && searchQuery.trim() ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            Aucun résultat pour « {searchQuery.trim()} ».
          </p>
        ) : (
          searchHits.map((hit) => (
            <button
              className="w-full cursor-pointer rounded-xl border border-border/50 bg-card/60 p-3 text-left transition-colors hover:bg-muted/40"
              key={hit.messageId}
              onClick={() => {
                onCloseDialog();
                onJumpToMessage(hit.messageId);
              }}
              type="button"
            >
              <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground">
                  {hit.role === "user" ? "Vous" : assistantName}
                </span>
                <span>
                  {new Date(hit.createdAt).toLocaleDateString("fr-FR")}
                </span>
              </div>
              <p className="line-clamp-2 text-xs text-muted-foreground">
                {hit.excerpt}
              </p>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * Section « Favoris » du hub May : messages favoris et épingles.
 */
export function MayHubFavoritesSection({
  assistantName,
  onCloseDialog,
  onJumpToMessage,
  onUnpin,
  open,
}: {
  assistantName: string;
  onCloseDialog: () => void;
  onJumpToMessage: (messageId: string) => void;
  onUnpin: (messageId: string, kind: "pin" | "favorite") => Promise<void>;
  open: boolean;
}) {
  const [pins, setPins] = useState<PinItem[]>([]);
  const [loadingPins, setLoadingPins] = useState(false);

  const loadPins = useCallback(async () => {
    setLoadingPins(true);
    try {
      const res = await fetch("/api/may/pins", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { items?: PinItem[] };
      setPins(data.items ?? []);
    } finally {
      setLoadingPins(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadPins();
  }, [loadPins, open]);

  return (
    <div className="space-y-3">
      {loadingPins ? (
        <div className="h-16 animate-pulse rounded-xl bg-muted/40" />
      ) : pins.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          Aucun message favori pour le moment.
        </p>
      ) : (
        <div className="space-y-2">
          {pins.map((item) => (
            <div
              className="rounded-xl border border-border/50 bg-card/60 p-3"
              key={item.id}
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <StarIcon className="size-3 text-warning" />
                  {item.role === "user" ? "Vous" : assistantName}
                </span>
                <button
                  aria-label="Retirer"
                  className="cursor-pointer rounded p-1 text-muted-foreground hover:text-destructive"
                  onClick={async () => {
                    await onUnpin(item.messageId, item.kind);
                    setPins((prev) => prev.filter((p) => p.id !== item.id));
                  }}
                  type="button"
                >
                  <TrashIcon className="size-3" />
                </button>
              </div>
              <button
                className="w-full cursor-pointer text-left text-xs text-muted-foreground hover:text-foreground"
                onClick={() => {
                  onCloseDialog();
                  onJumpToMessage(item.messageId);
                }}
                type="button"
              >
                {item.excerpt || "Message multimédia"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Section « Paramètres » rapides du hub May : quota, préférences actives et export.
 */
export function MayHubSettingsSection({
  assistantName,
  onExportMay,
  quota,
  settings,
}: {
  assistantName: string;
  onExportMay: () => void;
  quota: {
    exhausted: boolean;
    limit: number;
    percent: number;
    resetAt: string;
    used: number;
  };
  settings: MaySettingsDTO;
}) {
  return (
    <div className="space-y-4">
      <div className="surface-card space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-foreground">
            Quota hebdomadaire
          </span>
          <span
            className={cn(
              "font-semibold tabular-nums",
              quota.exhausted
                ? "text-destructive"
                : quota.percent >= 80
                  ? "text-warning"
                  : "text-foreground"
            )}
          >
            {quota.percent}%
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              quota.exhausted
                ? "bg-destructive"
                : quota.percent >= 80
                  ? "bg-warning"
                  : "bg-foreground"
            )}
            style={{ width: `${Math.min(100, quota.percent)}%` }}
          />
        </div>
        <p className="text-[11px] text-muted-foreground">
          Renouvellement :{" "}
          {new Date(quota.resetAt).toLocaleDateString("fr-FR", {
            dateStyle: "medium",
          })}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl border border-border/50 bg-card/60 p-3">
          <p className="text-[10.5px] text-muted-foreground">Fuseau horaire</p>
          <p className="mt-0.5 font-medium text-foreground">
            {settings.timezone}
          </p>
        </div>
        <div className="rounded-xl border border-border/50 bg-card/60 p-3">
          <p className="text-[10.5px] text-muted-foreground">Réactions emoji</p>
          <p className="mt-0.5 font-medium text-foreground">
            {MAY_REACTIONS_MODE_LABELS[settings.mayReactionsMode] ??
              settings.mayReactionsMode}
          </p>
        </div>
        <div className="rounded-xl border border-border/50 bg-card/60 p-3">
          <p className="text-[10.5px] text-muted-foreground">Proactivité</p>
          <p className="mt-0.5 font-medium text-foreground">
            {MAY_PROACTIVITY_LABELS[settings.proactivityLevel] ??
              settings.proactivityLevel}
          </p>
        </div>
        <div className="rounded-xl border border-border/50 bg-card/60 p-3">
          <p className="text-[10.5px] text-muted-foreground">Ton</p>
          <p className="mt-0.5 font-medium text-foreground">
            {MAY_TONE_LABELS[settings.tone] ?? settings.tone}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link href="/settings?tab=may">
            <SettingsIcon className="mr-1.5 size-3.5" />
            Tous les paramètres {assistantName}
            <ExternalLinkIcon className="ml-1.5 size-3" />
          </Link>
        </Button>
        <Button onClick={onExportMay} size="sm" type="button" variant="outline">
          <DownloadIcon className="mr-1.5 size-3.5" />
          Exporter mes données
        </Button>
      </div>
    </div>
  );
}
