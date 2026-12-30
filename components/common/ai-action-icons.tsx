"use client";

import { ArrowUpIcon, SquareIcon } from "@mdevs/icons";
import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

export type AiActionIconProps = {
  className?: string;
  size?: number | string;
} & Omit<SVGProps<SVGSVGElement>, "size">;

/**
 * Icône canonique d'envoi vers l'IA dans toute la suite mAI
 * (Chat, Agent, Plan, May, Pages, mAI Music, Quizzly, Vibe, Recherche, Site).
 */
export function AiSendIcon({ className, size, ...props }: AiActionIconProps) {
  return (
    <ArrowUpIcon
      aria-hidden="true"
      className={cn(size === undefined && "size-4", className)}
      size={size}
      {...props}
    />
  );
}

/**
 * Icône canonique d'arrêt de génération / exécution IA dans toute la suite mAI :
 * carré plein `SquareIcon` issu de `@mdevs/icons`.
 */
export function AiStopIcon({ className, size, ...props }: AiActionIconProps) {
  return (
    <SquareIcon
      aria-hidden="true"
      className={cn(
        size === undefined && "size-3.5",
        "fill-current",
        className
      )}
      size={size}
      {...props}
    />
  );
}
