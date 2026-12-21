"use client";

import type { ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

export type CommandPopoverTab = {
  count?: number;
  id: string;
  label: string;
};

/**
 * Coquille visuelle unifiée pour les palettes de commandes `/` et mentions `@` :
 * surface translucide achromatique cohérente avec `ComposerShell`, onglets de
 * filtrage rapide, compteur de résultats et rappel clavier en pied de menu.
 */
export function CommandPopoverShell({
  activeTab,
  ariaLabel,
  children,
  countLabel,
  id,
  onTabChange,
  shellRef,
  tabs,
  title,
}: {
  activeTab?: string;
  ariaLabel: string;
  children: ReactNode;
  countLabel: string;
  id: string;
  onTabChange?: (tabId: string) => void;
  shellRef?: Ref<HTMLDivElement>;
  tabs?: readonly CommandPopoverTab[];
  title: string;
}) {
  return (
    <div
      aria-label={ariaLabel}
      className="absolute right-0 bottom-full left-0 z-50 mb-3 overflow-hidden rounded-2xl border border-border/70 bg-popover/95 text-popover-foreground shadow-2xl backdrop-blur-xl ring-1 ring-border/40"
      id={id}
      ref={shellRef}
      role="listbox"
    >
      <div className="flex flex-col gap-2 border-b border-border/50 bg-muted/35 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {title}
          </span>
          <span className="rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border/40">
            {countLabel}
          </span>
        </div>
        {tabs && tabs.length > 0 && onTabChange ? (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  className={cn(
                    "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                    isActive
                      ? "bg-foreground text-background"
                      : "bg-background/60 text-muted-foreground hover:bg-background hover:text-foreground"
                  )}
                  key={tab.id}
                  onClick={() => onTabChange(tab.id)}
                  onMouseDown={(e) => e.preventDefault()}
                  type="button"
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === "number" && tab.count > 0 ? (
                    <span
                      className={cn(
                        "rounded-full px-1 text-[9px]",
                        isActive ? "bg-background/20" : "bg-muted"
                      )}
                    >
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="max-h-72 overflow-y-auto py-1 no-scrollbar">
        {children}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 bg-muted/25 px-3.5 py-1.5 text-[10px] text-muted-foreground">
        <span>
          <kbd className="rounded border border-border/60 bg-background px-1 py-0.5 font-mono text-[9px]">
            ↑↓
          </kbd>{" "}
          Naviguer
        </span>
        <span>
          <kbd className="rounded border border-border/60 bg-background px-1 py-0.5 font-mono text-[9px]">
            Entrée
          </kbd>{" "}
          /{" "}
          <kbd className="rounded border border-border/60 bg-background px-1 py-0.5 font-mono text-[9px]">
            Tab
          </kbd>{" "}
          Valider
        </span>
        <span>
          <kbd className="rounded border border-border/60 bg-background px-1 py-0.5 font-mono text-[9px]">
            Échap
          </kbd>{" "}
          Fermer
        </span>
      </div>
    </div>
  );
}

/** Met en évidence la première occurrence du filtre dans un libellé. */
export function HighlightMatch({
  query,
  text,
}: {
  query: string;
  text: string;
}) {
  const q = query.trim();
  if (!q) {
    return <>{text}</>;
  }
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) {
    return <>{text}</>;
  }
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-info/20 px-0.5 text-foreground">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}
