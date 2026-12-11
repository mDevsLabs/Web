"use client";

import type React from "react";
import { AgentIcon } from "@/components/agents/agent-icon";
import { cn } from "@/lib/utils";

export interface ResourceCardProps {
  /** Contenu central (ex. aperçu d'instructions). */
  body?: React.ReactNode;
  /** Couleur de la vignette d'icône (exemptée de la palette achromatique). */
  color: string;
  /** Description courte affichée sous le titre. */
  description: string;
  /** Classe additionnelle sur la description (ex. `truncate` vs `line-clamp-2`). */
  descriptionClassName?: string;
  /** Pied de carte (badges, métadonnées, boutons d'action). */
  footer?: React.ReactNode;
  /** Classes additionnelles sur le conteneur `surface-card`. */
  highlightClassName?: string;
  /** Identifiant d'icône résolu par `AgentIcon`. */
  icon: string | null | undefined;
  /** Menu d'actions ou contrôle en haut à droite. */
  menu?: React.ReactNode;
  /** Titre principal de la carte. */
  title: string;
  /** Badges ou icônes inline affichés à côté du titre (ex. épingle, actif). */
  titleBadges?: React.ReactNode;
}

/**
 * Carte paramétrée partagée par les grilles Agents (/agents) et Skills (/skills)
 * afin d'éviter la duplication de mise en page tout en laissant à chaque domaine
 * ses badges, menus et actions propres.
 */
export function ResourceCard({
  body,
  color,
  description,
  descriptionClassName = "line-clamp-2",
  footer,
  highlightClassName,
  icon,
  menu,
  title,
  titleBadges,
}: ResourceCardProps) {
  return (
    <div
      className={cn(
        "surface-card group relative flex flex-col p-4 transition-all duration-200 hover:shadow-md",
        highlightClassName
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex size-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
            style={{ backgroundColor: color }}
          >
            <AgentIcon icon={icon} size={20} variant="plain" />
          </div>
          <div className="min-w-0">
            <h3 className="flex items-center gap-1.5 truncate text-sm font-semibold text-foreground">
              <span className="truncate">{title}</span>
              {titleBadges}
            </h3>
            <p
              className={cn(
                "text-[12px] text-muted-foreground",
                descriptionClassName
              )}
            >
              {description}
            </p>
          </div>
        </div>
        {menu}
      </div>

      {body}

      {footer ? (
        <div className="flex flex-col gap-2 border-t border-border/40 pt-2">
          {footer}
        </div>
      ) : null}
    </div>
  );
}
