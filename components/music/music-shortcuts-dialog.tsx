"use client";

import { KeyboardIcon, XIcon } from "@mdevs/icons";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export const MAI_MUSIC_SHORTCUTS_DIALOG_EVENT = "mai-music:shortcuts-dialog";

const SHORTCUTS: readonly { keys: readonly string[]; label: string }[] = [
  { keys: ["Espace"], label: "Lecture / Pause" },
  { keys: ["←", "→"], label: "Reculer / Avancer de 10 secondes" },
  { keys: ["Shift", "← / →"], label: "Piste précédente / suivante" },
  { keys: ["L"], label: "Ajouter / retirer des favoris" },
  { keys: ["M"], label: "Activer / désactiver le mode muet" },
  { keys: ["S"], label: "Activer / désactiver la lecture aléatoire" },
  { keys: ["R"], label: "Changer le mode de répétition" },
  { keys: ["F"], label: "Ouvrir / fermer la vue plein écran" },
  { keys: ["A"], label: "Définir le point A (boucle A-B)" },
  { keys: ["B"], label: "Définir le point B ou réinitialiser la boucle" },
  { keys: ["?"], label: "Afficher / masquer cette aide" },
];

/**
 * Fenêtre d'aide présentant tous les raccourcis clavier disponibles sur mAI Music.
 */
export function MusicShortcutsDialog({
  onClose,
  open,
}: {
  onClose: () => void;
  open: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      aria-label="Raccourcis clavier mAI Music"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4 backdrop-blur-xs"
      role="dialog"
    >
      <button
        aria-label="Fermer l'aide"
        className="fixed inset-0"
        onClick={onClose}
        type="button"
      />
      <div className="surface-card relative z-10 w-full max-w-md space-y-4 shadow-xl">
        <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-3">
          <div className="flex items-center gap-2">
            <KeyboardIcon className="size-4 text-foreground" />
            <h2 className="text-sm font-semibold text-foreground">
              Raccourcis clavier mAI Music
            </h2>
          </div>
          <Button
            aria-label="Fermer"
            onClick={onClose}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <XIcon className="size-4" />
          </Button>
        </div>

        <ul className="space-y-2 text-xs">
          {SHORTCUTS.map((item) => (
            <li
              className="flex items-center justify-between gap-3 py-0.5"
              key={item.label}
            >
              <span className="text-muted-foreground">{item.label}</span>
              <span className="flex shrink-0 items-center gap-1">
                {item.keys.map((key) => (
                  <kbd
                    className="rounded-md border border-border/70 bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground"
                    key={key}
                  >
                    {key}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
