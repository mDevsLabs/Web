"use client";

import {
  BrainIcon,
  GlobeIcon,
  ImageIcon,
  ListChecksIcon,
  MicIcon,
  XIcon,
} from "@mdevs/icons";
import { useMemo } from "react";
import type { AgentRequestOptions } from "@/hooks/use-agent-chat";

const ONE_SHOT_CHIP_META: Partial<
  Record<keyof AgentRequestOptions, { icon: typeof BrainIcon; label: string }>
> = {
  audioEnabled: { icon: MicIcon, label: "Créer un audio" },
  forceWeb: { icon: GlobeIcon, label: "Recherche Web" },
  imageEnabled: { icon: ImageIcon, label: "Créer une image" },
  memoryEnabled: { icon: BrainIcon, label: "Mémoire" },
};

/**
 * Bandeau des pastilles d'options actives du compositeur Agent / Plan.
 */
export function AgentComposerChips({
  mode,
  onOptionsChange,
  options,
}: {
  mode: "agent" | "plan";
  onOptionsChange: (patch: Partial<AgentRequestOptions>) => void;
  options: AgentRequestOptions;
}) {
  const activeOneShotChips = useMemo(
    () =>
      (
        Object.entries(ONE_SHOT_CHIP_META) as [
          keyof AgentRequestOptions,
          { icon: typeof BrainIcon; label: string },
        ][]
      ).filter(([key]) => options[key] === true),
    [options]
  );

  if (mode !== "plan" && activeOneShotChips.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-1">
      {mode === "plan" ? (
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary"
          data-testid="plan-tasks-locked-chip"
          title="Le mode Tâches est toujours actif et non désactivable en mode Plan."
        >
          <ListChecksIcon className="size-3" />
          Tâches
        </span>
      ) : null}
      {activeOneShotChips.map(([key, meta]) => {
        const Icon = meta.icon;
        return (
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary"
            key={String(key)}
          >
            <Icon className="size-3" />
            {meta.label}
            <button
              aria-label={`Retirer ${meta.label}`}
              className="ml-0.5 flex size-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full hover:bg-primary/20 sm:size-5"
              onClick={() =>
                onOptionsChange({
                  [key]: false,
                } as Partial<AgentRequestOptions>)
              }
              type="button"
            >
              <XIcon className="size-3" />
            </button>
          </span>
        );
      })}
    </div>
  );
}
