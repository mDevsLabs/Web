"use client";

import { LayersIcon, Loader2Icon, SparklesIcon } from "@mdevs/icons";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  AUTO_COMPACT_MAX_PCT,
  AUTO_COMPACT_MIN_PCT,
  type ContextBreakdown,
  computeContextBreakdown,
  formatExactNumberFr,
  formatTokenCountFr,
} from "@/lib/chat/context-budget";
import { useIsInFlightChat } from "@/lib/chat/in-flight";
import { cn, fetcher } from "@/lib/utils";

/**
 * Pastille + panneau détaillé de contexte et de compaction pour Chat, Agent et Plan.
 *
 * Affiche :
 * - caractères du message en cours / capacité max ;
 * - pourcentage utilisé et total de jetons estimés vs fenêtre réelle du modèle ;
 * - barre horizontale segmentée (6 catégories) ;
 * - légende chiffrée (Prompt système, Définitions d'outils, Règles, Skills,
 *   MCP & outils dynamiques, Conversation) ;
 * - total cumulé de jetons consommés dans la conversation ;
 * - seuil d'auto-compaction configurable et bouton `/compact` immédiat.
 */
export function ContextMeterPopover({
  chatId,
  contextWindow,
  draftText,
  isHome = false,
  modelId,
  onCompacted,
}: {
  chatId?: string | null;
  contextWindow?: number | null;
  draftText: string;
  isHome?: boolean;
  modelId: string;
  onCompacted?: (savedTokens: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [savingPref, setSavingPref] = useState(false);

  const query = new URLSearchParams({ model: modelId });
  if (contextWindow && contextWindow > 0) {
    query.set("contextWindow", String(Math.round(contextWindow)));
  }

  const isInFlight = useIsInFlightChat(chatId);

  const { data: remote, mutate } = useSWR<ContextBreakdown>(
    chatId && !isHome && !isInFlight
      ? `/api/chat/${chatId}/context?${query.toString()}`
      : null,
    fetcher,
    {
      dedupingInterval: 10_000,
      revalidateOnFocus: false,
      shouldRetryOnError: (error) =>
        (error as { status?: number } | undefined)?.status !== 404,
    }
  );

  const [localThresholdPct, setLocalThresholdPct] = useState<number>(
    remote?.autoCompactThresholdPct ?? 80
  );
  const [localAutoCompact, setLocalAutoCompact] = useState<boolean>(
    remote?.autoCompactEnabled ?? true
  );

  useEffect(() => {
    if (remote) {
      setLocalThresholdPct(remote.autoCompactThresholdPct);
      setLocalAutoCompact(remote.autoCompactEnabled);
    }
  }, [remote]);

  const breakdown = computeContextBreakdown({
    autoCompactEnabled: localAutoCompact,
    autoCompactThresholdPct: localThresholdPct,
    compactedCount: remote?.compactedCount ?? 0,
    compactedTokens: remote?.compactedTokens ?? 0,
    contextWindow: contextWindow ?? remote?.contextWindow ?? 131_072,
    contextWindowEstimated: !(contextWindow || remote?.contextWindow),
    conversationTokens:
      remote?.segments.find((s) => s.key === "conversation")?.tokens ?? 93,
    cumulativeTokens: remote?.cumulativeTokens ?? 0,
    draftText,
    mcpTokens: remote?.segments.find((s) => s.key === "mcp")?.tokens ?? 0,
    rulesTokens: remote?.segments.find((s) => s.key === "rules")?.tokens ?? 110,
    skillsTokens: remote?.segments.find((s) => s.key === "skills")?.tokens ?? 0,
    systemTokens:
      remote?.segments.find((s) => s.key === "system")?.tokens ?? 2500,
    toolsTokens:
      remote?.segments.find((s) => s.key === "tools")?.tokens ?? 1500,
  });

  const handleCompact = useCallback(async () => {
    if (!chatId || isHome) {
      toast.info("Ouvrez une conversation active pour compacter son contexte.");
      return;
    }
    setCompacting(true);
    try {
      const res = await fetch(`/api/chat/${chatId}/compact`, {
        body: JSON.stringify({ modelId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await res.json().catch(() => null)) as {
        compactedCount?: number;
        message?: string;
        savedTokens?: number;
      } | null;
      if (!res.ok) {
        toast.error(payload?.message ?? "La compaction a échoué.");
        return;
      }
      const saved = payload?.savedTokens ?? 0;
      const count = payload?.compactedCount ?? 0;
      toast.success(
        count > 0
          ? `Contexte compacté : ${count} message(s) synthétisé(s) (~${formatTokenCountFr(saved)} jetons économisés).`
          : "Le contexte est déjà suffisamment compact."
      );
      await mutate();
      onCompacted?.(saved);
    } finally {
      setCompacting(false);
    }
  }, [chatId, isHome, modelId, mutate, onCompacted]);

  const persistAutoCompact = async (next: {
    autoCompactEnabled?: boolean;
    autoCompactThresholdPct?: number;
  }) => {
    setSavingPref(true);
    try {
      const res = await fetch("/api/user/preferences", {
        body: JSON.stringify(next),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      if (!res.ok) {
        toast.error("Impossible d'enregistrer le réglage de compaction.");
        return;
      }
      await mutate();
    } finally {
      setSavingPref(false);
    }
  };

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button
          aria-label={`Contexte utilisé : ${breakdown.usedPct} pour cent`}
          className={cn(
            "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border/50 bg-background/70 px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border hover:text-foreground",
            breakdown.shouldAutoCompact && "border-warning/50 text-warning"
          )}
          data-testid="context-meter-trigger"
          title="Contexte, jetons et compaction (/compact)"
          type="button"
        >
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full",
              breakdown.shouldAutoCompact
                ? "bg-warning"
                : breakdown.usedPct >= 60
                  ? "bg-info"
                  : "bg-foreground/70"
            )}
          />
          <span className="tabular-nums">{breakdown.usedPct}%</span>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="w-80 rounded-2xl border border-border/70 bg-popover p-4 shadow-2xl"
        side="top"
      >
        <div className="space-y-3">
          {/* Caractères du message */}
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 font-semibold text-foreground">
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-full bg-foreground"
              />
              Caractères du message
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {formatExactNumberFr(breakdown.messageChars)} /{" "}
              {formatExactNumberFr(breakdown.maxMessageChars)}
            </span>
          </div>

          <div className="border-t border-border/50 pt-3">
            {/* Résumé % et fenêtre */}
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground tabular-nums">
                {breakdown.usedPct}% utilisé
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                ~{formatTokenCountFr(breakdown.usedTokens)} /{" "}
                {formatTokenCountFr(breakdown.contextWindow)} jetons
              </span>
            </div>

            {/* Barre segmentée 6 catégories */}
            <div
              aria-label="Répartition du contexte"
              className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-muted"
              role="img"
            >
              {breakdown.segments.map((segment) => {
                const widthPct = Math.max(
                  segment.tokens > 0 ? 1 : 0,
                  (segment.tokens / breakdown.contextWindow) * 100
                );
                if (widthPct <= 0) return null;
                return (
                  <span
                    key={segment.key}
                    style={{
                      backgroundColor: segment.color,
                      width: `${Math.min(100, widthPct)}%`,
                    }}
                    title={`${segment.label} : ${formatTokenCountFr(segment.tokens)}`}
                  />
                );
              })}
            </div>
          </div>

          {/* Détail des 6 catégories */}
          <ul className="space-y-1.5 text-xs">
            {breakdown.segments.map((segment) => (
              <li
                className="flex items-center justify-between gap-2"
                key={segment.key}
              >
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span
                    aria-hidden
                    className="inline-block size-2.5 shrink-0 rounded-[4px]"
                    style={{ backgroundColor: segment.color }}
                  />
                  <span>{segment.label}</span>
                </span>
                <span className="font-mono text-[11px] text-foreground tabular-nums">
                  {formatTokenCountFr(segment.tokens)}
                </span>
              </li>
            ))}
          </ul>

          {/* Total cumulé consommé sur la conversation */}
          {breakdown.cumulativeTokens > 0 ? (
            <div className="flex items-center justify-between rounded-xl bg-muted/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <LayersIcon className="size-3.5" />
                Total consommé (conversation)
              </span>
              <span className="font-mono font-medium text-foreground tabular-nums">
                {formatTokenCountFr(breakdown.cumulativeTokens)} jetons
              </span>
            </div>
          ) : null}

          {/* Auto-compaction + seuil configurable */}
          <div className="space-y-2 border-t border-border/50 pt-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>
                Compaction automatique à partir de{" "}
                <strong className="font-mono text-foreground">
                  {formatTokenCountFr(breakdown.autoCompactThresholdTokens)}{" "}
                  jetons
                </strong>
              </span>
              <input
                aria-label="Activer la compaction automatique"
                checked={localAutoCompact}
                className="size-3.5 cursor-pointer accent-foreground"
                disabled={savingPref}
                onChange={(e) => {
                  const next = e.target.checked;
                  setLocalAutoCompact(next);
                  void persistAutoCompact({ autoCompactEnabled: next });
                }}
                type="checkbox"
              />
            </div>

            {localAutoCompact ? (
              <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                <span>Seuil</span>
                <input
                  aria-label="Seuil d'auto-compaction en pourcentage"
                  className="flex-1 cursor-pointer accent-foreground"
                  disabled={savingPref}
                  max={AUTO_COMPACT_MAX_PCT}
                  min={AUTO_COMPACT_MIN_PCT}
                  onChange={(e) => setLocalThresholdPct(Number(e.target.value))}
                  onMouseUp={() =>
                    void persistAutoCompact({
                      autoCompactThresholdPct: localThresholdPct,
                    })
                  }
                  onTouchEnd={() =>
                    void persistAutoCompact({
                      autoCompactThresholdPct: localThresholdPct,
                    })
                  }
                  step={5}
                  type="range"
                  value={localThresholdPct}
                />
                <span className="font-mono tabular-nums">
                  {localThresholdPct}%
                </span>
              </div>
            ) : null}

            <Button
              className="w-full gap-1.5 text-xs"
              disabled={compacting || !chatId || isHome}
              onClick={() => void handleCompact()}
              size="sm"
              type="button"
              variant="outline"
            >
              {compacting ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <SparklesIcon className="size-3.5" />
              )}
              {compacting
                ? "Compaction en cours…"
                : "Compacter maintenant (/compact)"}
            </Button>

            {breakdown.contextWindowEstimated ? (
              <p className="text-[10px] text-muted-foreground/80">
                Fenêtre par défaut estimée — synchronisée dès réception des
                métadonnées du modèle.
              </p>
            ) : null}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
