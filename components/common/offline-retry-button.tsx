"use client";

import { RefreshCwIcon } from "@mdevs/icons";

/** Bouton client de rechargement sur la page publique hors-ligne `/offline`. */
export function OfflineRetryButton() {
  return (
    <button
      className="inline-flex items-center justify-center gap-2 rounded-xl bg-foreground text-background px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
      onClick={() => window.location.reload()}
      type="button"
    >
      <RefreshCwIcon className="size-4" />
      Réessayer
    </button>
  );
}
