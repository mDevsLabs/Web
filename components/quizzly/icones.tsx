/**
 * Médailles de ligue et jetons de classe via @mdevs/icons.
 * La couleur vient des variables de `.quizzly-root`.
 */

import {
  AwardIcon,
  CrownIcon,
  GemIcon,
  MedalIcon,
  ShieldIcon,
  SparklesIcon,
} from "@mdevs/icons";
import type { ComponentType } from "react";
import type { LeagueId } from "@/lib/quizzly/leagues";
import { libelleLigue } from "@/lib/quizzly/leagues";
import { libelleAnnee, type SchoolYear } from "@/lib/quizzly/program";
import { cn } from "@/lib/utils";

type IconeComp = ComponentType<{ className?: string }>;

const ICONE_PAR_LIGUE: Record<LeagueId, IconeComp> = {
  bronze: ShieldIcon,
  champion: CrownIcon,
  diamond: SparklesIcon,
  gold: AwardIcon,
  platinum: GemIcon,
  silver: MedalIcon,
};

export function IconeLigue({
  className,
  league,
}: {
  className?: string;
  league: LeagueId;
}) {
  const Icone = ICONE_PAR_LIGUE[league] ?? ShieldIcon;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-full",
        className
      )}
      style={{
        background: `color-mix(in oklch, var(--q-league-${league}) 14%, transparent)`,
        color: `var(--q-league-${league})`,
      }}
    >
      <Icone aria-hidden className="size-[62%]" />
    </span>
  );
}

export function IconeClasse({
  className,
  year,
}: {
  className?: string;
  year: SchoolYear | string;
}) {
  const libelle = (
    year === "6e" ||
    year === "5e" ||
    year === "4e" ||
    year === "3e" ||
    year === "2nde" ||
    year === "1ere" ||
    year === "terminale"
      ? libelleAnnee(year)
      : year
  ).slice(0, 3);
  return (
    <span
      aria-hidden
      className={
        className ??
        "inline-flex size-8 items-center justify-center rounded-full text-[10px] font-medium"
      }
      style={{
        background: `color-mix(in oklch, var(--q-year-${year}) 20%, transparent)`,
        color: `var(--q-year-${year})`,
      }}
    >
      {libelle}
    </span>
  );
}

export function nomLigue(league: LeagueId): string {
  return libelleLigue(league);
}
