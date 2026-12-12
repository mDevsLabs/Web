"use client";

import { CheckIcon, Columns2Icon, GitForkIcon } from "@mdevs/icons";
import { estimateSingleRunTokens } from "@/lib/chat/compare";

export type CompareResultSlot = {
  error?: string | null;
  loading: boolean;
  modelId: string;
  modelName: string;
  text: string;
};

/**
 * Composant UI de comparaison de deux modèles côte-à-côte :
 * - affiche l'estimation transparente du double décompte avant envoi ;
 * - permet de garder une seule réponse (« Garder A » / « Garder B ») ou les
 *   deux via le mécanisme de fork existant (`POST /api/chats/[id]/fork`).
 */
export function CompareModelsPanel({
  left,
  onKeepBoth,
  onKeepWinner,
  promptPreview,
  right,
}: {
  left: CompareResultSlot;
  onKeepBoth?: () => void;
  onKeepWinner: (side: "left" | "right") => void;
  promptPreview?: string;
  right: CompareResultSlot;
}) {
  const estimatedDouble =
    estimateSingleRunTokens(promptPreview?.length ?? 200) * 2;

  return (
    <section className="surface-card flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Columns2Icon className="size-4 text-foreground" />
          <h3 className="text-sm font-semibold text-foreground">
            Comparaison côte-à-côte
          </h3>
        </div>
        <span className="text-[11px] text-muted-foreground">
          Double décompte estimé : ~{estimatedDouble.toLocaleString("fr-FR")}{" "}
          tokens
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {(
          [
            { key: "left" as const, slot: left },
            { key: "right" as const, slot: right },
          ] as const
        ).map(({ key, slot }) => (
          <div
            className="rounded-xl border border-border/60 bg-background/60 p-3 flex flex-col gap-2"
            key={key}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border/40 pb-2">
              <span className="text-xs font-semibold text-foreground truncate">
                {slot.modelName || slot.modelId}
              </span>
              {!slot.error && !slot.loading && slot.text && (
                <button
                  className="inline-flex items-center gap-1 rounded-lg bg-foreground text-background px-2.5 py-1 text-[11px] font-medium hover:opacity-90 cursor-pointer"
                  onClick={() => onKeepWinner(key)}
                  type="button"
                >
                  <CheckIcon className="size-3" />
                  Garder
                </button>
              )}
            </div>

            {slot.error ? (
              <p className="text-xs text-destructive">{slot.error}</p>
            ) : slot.loading && !slot.text ? (
              <p className="text-xs text-muted-foreground animate-pulse">
                Génération en cours...
              </p>
            ) : (
              <div className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                {slot.text}
              </div>
            )}
          </div>
        ))}
      </div>

      {onKeepBoth &&
        !left.loading &&
        !right.loading &&
        left.text &&
        right.text && (
          <div className="flex justify-end">
            <button
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
              onClick={onKeepBoth}
              type="button"
            >
              <GitForkIcon className="size-3.5" />
              Garder les deux (créer une branche)
            </button>
          </div>
        )}
    </section>
  );
}
