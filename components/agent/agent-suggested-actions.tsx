"use client";

import { ArrowRightIcon, SparklesIcon } from "@mdevs/icons";
import { useState } from "react";
import { toast } from "sonner";
import { apiEndpoints } from "@/lib/client/api-endpoints";
import { sanitizeNotificationLink } from "@/lib/notifications/link";
import { sanitizeExternalHttpUrl } from "@/lib/search/url-safety";

// Actions suggérées d'un run Agent : strictement pilotées par le registre
// serveur. Le composant reçoit des actions déjà validées (identifiant connu,
// payload conforme, outils compatibles) ; un clic envoie l'identifiant et le
// payload au serveur, qui revalide tout avant d'exécuter. Le frontend
// n'exécute jamais une commande libre du modèle.

export type SuggestedActionDisplay = {
  id: string;
  label: string;
  payload: Record<string, unknown>;
};

export function AgentSuggestedActions({
  actions,
  runId,
}: {
  actions: SuggestedActionDisplay[];
  runId: string;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());

  if (actions.length === 0) {
    return null;
  }

  const handleAction = async (action: SuggestedActionDisplay) => {
    if (busyId || doneIds.has(action.id)) {
      return;
    }
    setBusyId(action.id);
    try {
      const response = await fetch(
        apiEndpoints.agentRunSuggestedAction(runId),
        {
          body: JSON.stringify({
            actionId: action.id,
            payload: action.payload ?? {},
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }
      );
      const data = (await response.json().catch(() => null)) as {
        link?: string;
        ok?: boolean;
      } | null;
      if (!response.ok || !data?.ok) {
        toast.error(
          "Cette action n'est plus disponible avec l'état actuel du run."
        );
        return;
      }
      setDoneIds((current) => new Set(current).add(action.id));
      toast.success("Action effectuée.");
      // F-42 : le lien vient des données d'un run Agent, pas d'une constante.
      // `window.open` exécute `javascript:` et ouvre n'importe quel hôte : on
      // n'ouvre qu'une URL HTTP(S) normalisée, sans référence à l'ouvreur.
      const safeLink =
        sanitizeExternalHttpUrl(data.link) ??
        sanitizeNotificationLink(data.link);
      if (safeLink) {
        window.open(safeLink, "_blank", "noopener,noreferrer");
      }
    } catch {
      toast.error("Impossible d'effectuer cette action pour le moment.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="flex flex-col gap-1.5"
      data-testid="agent-suggested-actions"
    >
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        <SparklesIcon className="size-3" />
        Actions suggérées
      </p>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => {
          const isDone = doneIds.has(action.id);
          return (
            <button
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border/50 bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              data-testid={`agent-suggested-action-${action.id}`}
              disabled={busyId !== null || isDone}
              key={action.id}
              onClick={() => handleAction(action)}
              type="button"
            >
              {isDone ? "Effectuée" : action.label}
              {isDone ? null : <ArrowRightIcon className="size-3" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
