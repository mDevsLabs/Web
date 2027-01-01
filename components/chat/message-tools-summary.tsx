"use client";

import {
  CheckCircleIcon,
  ClockIcon,
  Loader2Icon,
  WrenchIcon,
  XCircleIcon,
} from "@mdevs/icons";
import { useMemo, useRef } from "react";
import {
  type SummarizedToolCall,
  summarizeMessageToolCalls,
  type ToolSummaryPartInput,
  type ToolSummaryStatus,
} from "@/lib/ai/tools/display";
import { PluginToolLogo } from "@/lib/integrations/logo";
import type { ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

function statusIcon(status: ToolSummaryStatus) {
  switch (status) {
    case "running":
      return <Loader2Icon className="size-3 shrink-0 animate-spin text-info" />;
    case "waiting_approval":
      return <ClockIcon className="size-3 shrink-0 text-warning" />;
    case "error":
      return <XCircleIcon className="size-3 shrink-0 text-destructive" />;
    case "denied":
      return <XCircleIcon className="size-3 shrink-0 text-warning" />;
    case "done":
      return <CheckCircleIcon className="size-3 shrink-0 text-success" />;
  }
}

function statusTitle(item: SummarizedToolCall): string {
  const countSuffix = item.count > 1 ? ` (${item.count} appels)` : "";
  switch (item.status) {
    case "running":
      return `${item.label}${countSuffix} — En cours`;
    case "waiting_approval":
      return `${item.label}${countSuffix} — Approbation requise`;
    case "error":
      return `${item.label}${countSuffix} — Erreur`;
    case "denied":
      return `${item.label}${countSuffix} — Refusé`;
    case "done":
      return `${item.label}${countSuffix} — Aller au résultat`;
  }
}

/**
 * Bandeau compact et cliquable en tête d'une réponse de l'assistant listant
 * tous les outils sollicités pendant le tour, leur statut et un saut direct
 * vers la carte correspondante dans le fil.
 */
export function MessageToolsSummary({
  messageId,
  parts,
}: {
  messageId: string;
  parts: NonNullable<ChatMessage["parts"]>;
}) {
  const cycleIndexRef = useRef<Record<string, number>>({});

  const summary = useMemo(
    () => summarizeMessageToolCalls(messageId, parts as ToolSummaryPartInput[]),
    [messageId, parts]
  );

  if (summary.length === 0) {
    return null;
  }

  const totalCalls = summary.reduce((acc, item) => acc + item.count, 0);

  const handleJumpToTool = (item: SummarizedToolCall) => {
    if (typeof document === "undefined" || item.anchorIds.length === 0) {
      return;
    }
    const cursor = cycleIndexRef.current[item.rawToolId] ?? 0;
    const anchorId = item.anchorIds[cursor % item.anchorIds.length];
    cycleIndexRef.current[item.rawToolId] =
      (cursor + 1) % item.anchorIds.length;

    const target = anchorId ? document.getElementById(anchorId) : null;
    if (!target) {
      return;
    }
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("ring-2", "ring-foreground/25");
    window.setTimeout(() => {
      target.classList.remove("ring-2", "ring-foreground/25");
    }, 1200);
  };

  return (
    <div
      aria-label="Outils utilisés dans cette réponse"
      className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/65 bg-card/75 px-3 py-2 shadow-xs backdrop-blur-xs"
      data-testid="message-tools-summary"
    >
      <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
        <WrenchIcon className="size-3 shrink-0 text-foreground/75" />
        <span>Outils utilisés{totalCalls > 1 ? ` (${totalCalls})` : ""}</span>
      </span>

      {summary.map((item) => (
        <button
          className={cn(
            "chip px-2.5 py-0.5 text-[11px] font-medium text-foreground",
            item.status === "error" &&
              "border-destructive/40 bg-destructive/12 text-destructive",
            item.status === "running" &&
              "border-info/40 bg-info/12 text-foreground"
          )}
          key={item.rawToolId}
          onClick={() => handleJumpToTool(item)}
          title={statusTitle(item)}
          type="button"
        >
          <PluginToolLogo
            className="size-3.5 shrink-0 text-muted-foreground"
            toolId={item.rawToolId}
          />
          <span className="truncate max-w-[180px]">{item.label}</span>
          {item.count > 1 && (
            <span className="rounded bg-muted px-1 text-[10px] font-semibold text-muted-foreground tabular-nums">
              ×{item.count}
            </span>
          )}
          {statusIcon(item.status)}
        </button>
      ))}
    </div>
  );
}
