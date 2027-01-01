"use client";

import { KeyboardIcon } from "@mdevs/icons";
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatShortcutKeys,
  SHORTCUT_CATALOG,
  SHORTCUT_CATEGORY_LABELS,
  type ShortcutCategory,
} from "@/lib/shortcuts/catalog";

const CATEGORY_ORDER: readonly ShortcutCategory[] = [
  "search",
  "navigation",
  "edition",
];

/**
 * Modale d'aide listant tous les raccourcis clavier Ctrl / ⌘ disponibles dans
 * la suite mAI, groupés par usage. Déclenchable via `Ctrl+/` (ou `⌘/`) et
 * depuis la barre de commande universelle.
 */
export function ShortcutsHelpDialog({
  onOpenChange,
  open,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [isApple, setIsApple] = useState(false);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      setIsApple(/mac|iphone|ipad|ipod/i.test(navigator.platform ?? ""));
    }
  }, []);

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto border border-border/60 bg-card/95 backdrop-blur-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <KeyboardIcon className="size-4" />
            </span>
            Raccourcis clavier
          </DialogTitle>
          <DialogDescription>
            Accédez plus rapidement à vos espaces, Projets, Pages et outils sans
            quitter le clavier.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 flex flex-col gap-5">
          {CATEGORY_ORDER.map((category) => {
            const items = SHORTCUT_CATALOG.filter(
              (item) => item.category === category
            );
            if (items.length === 0) {
              return null;
            }
            return (
              <section className="flex flex-col gap-2" key={category}>
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {SHORTCUT_CATEGORY_LABELS[category]}
                </h3>
                <div className="divide-y divide-border/40 rounded-xl border border-border/60 bg-background/60">
                  {items.map((shortcut) => (
                    <div
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      key={shortcut.id}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">
                          {shortcut.label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {shortcut.description}
                        </p>
                      </div>
                      <kbd className="shrink-0 rounded-md border border-border bg-muted/60 px-2 py-1 font-mono text-[11px] font-semibold text-foreground shadow-2xs">
                        {formatShortcutKeys(shortcut, isApple)}
                      </kbd>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <p className="mt-1 text-[11px] text-muted-foreground">
          Les raccourcis de navigation sont automatiquement suspendus lorsque
          vous rédigez dans un champ texte ou dans un éditeur.
        </p>
      </DialogContent>
    </Dialog>
  );
}
