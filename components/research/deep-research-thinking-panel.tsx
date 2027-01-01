"use client";

import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "@/components/ai-elements/reasoning";
import { formatResearchEventLabel } from "@/lib/research/live-activity";
import type {
  DeepResearchJobDTO,
  DeepResearchThoughtEntry,
} from "@/lib/research/types";

/**
 * Panneau dépliable affichant en direct la réflexion réelle du modèle (si
 * émise) ainsi que le fil chronologique des étapes et requêtes exécutées.
 */
export function DeepResearchThinkingPanel({
  isActive,
  planEvents,
  queries,
  thoughts,
}: {
  isActive: boolean;
  planEvents: DeepResearchJobDTO["planEvents"];
  queries: string[];
  thoughts: DeepResearchThoughtEntry[];
}) {
  const stepEvents = planEvents.filter((ev) => ev.eventType !== "thinking");
  const hasContent =
    thoughts.length > 0 || queries.length > 0 || stepEvents.length > 0;

  if (!(isActive || hasContent)) {
    return null;
  }

  const combinedThoughts = thoughts
    .map((entry) => `**${entry.phase}**\n\n${entry.text}`)
    .join("\n\n---\n\n");

  const fallbackSteps = stepEvents
    .slice(-10)
    .map(
      (ev) =>
        `- \`${ev.createdAt.slice(11, 19)}\` ${formatResearchEventLabel(ev)}`
    )
    .join("\n");

  const reasoningText = combinedThoughts
    ? `${combinedThoughts}${fallbackSteps ? `\n\n**Journal d'exécution**\n\n${fallbackSteps}` : ""}`
    : fallbackSteps || "Préparation du plan de recherche…";

  return (
    <Reasoning
      className="mb-0"
      data-testid="deep-research-reasoning"
      defaultOpen={isActive}
      isStreaming={isActive}
    >
      <ReasoningTrigger
        getThinkingMessage={(streaming) =>
          streaming ? "Réflexion et exploration en cours…" : "Voir la réflexion"
        }
      />
      <ReasoningContent>{reasoningText}</ReasoningContent>
    </Reasoning>
  );
}
