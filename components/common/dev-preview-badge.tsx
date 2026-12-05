"use client";

import { FlaskConicalIcon, XIcon } from "@mdevs/icons";
import { useState } from "react";

/**
 * Pastille discrète affichée uniquement en mode Aperçu Dev local
 * (`http://localhost:3000/` sans connexion, requêtes IA simulées).
 */
export function DevPreviewBadge({ noAi }: { noAi: boolean }) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) {
    return null;
  }

  return (
    <div
      className="fixed right-3 bottom-3 z-50 flex items-center gap-2 rounded-full border border-warning/30 bg-background/90 px-3 py-1.5 text-xs shadow-sm backdrop-blur-md"
      data-testid="dev-preview-badge"
      role="status"
    >
      <FlaskConicalIcon
        aria-hidden="true"
        className="size-3.5 shrink-0 text-warning"
      />
      <span className="font-medium text-foreground">Mode Dev</span>
      <span className="text-muted-foreground">
        {noAi ? "Sans connexion · IA simulée" : "Sans connexion · IA active"}
      </span>
      <button
        aria-label="Masquer l'indicateur Mode Dev"
        className="ml-0.5 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        onClick={() => setDismissed(true)}
        type="button"
      >
        <XIcon aria-hidden="true" className="size-3" />
      </button>
    </div>
  );
}
