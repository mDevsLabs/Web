"use client";

/**
 * Vignettes de la boutique Quizzly.
 * Strictement des icônes issues de @mdevs/icons, aucun dessin ni bitmap ad-hoc.
 */

import {
  AtomIcon,
  AwardIcon,
  BookOpenIcon,
  CompassIcon,
  CrownIcon,
  DiamondIcon,
  FeatherIcon,
  FlameIcon,
  GemIcon,
  GiftIcon,
  GraduationCapIcon,
  HeartIcon,
  HeartPlusIcon,
  HourglassIcon,
  LeafIcon,
  LightbulbIcon,
  MedalIcon,
  OrbitIcon,
  RocketIcon,
  ShieldIcon,
  SnowflakeIcon,
  SparklesIcon,
  SunIcon,
  TrophyIcon,
  UserIcon,
  ZapIcon,
} from "@mdevs/icons";
import type { ComponentType } from "react";
import { libelleArticle } from "@/lib/quizzly/shop";
import { cn } from "@/lib/utils";

type IconeType = ComponentType<{ className?: string }>;

const ICONES_ARTICLES: Record<
  string,
  { icone: IconeType; fond: string; couleur: string }
> = {
  "badge-atome": {
    couleur: "text-cyan-600 dark:text-cyan-400",
    fond: "bg-cyan-500/10 dark:bg-cyan-500/20",
    icone: AtomIcon,
  },
  "badge-boussole": {
    couleur: "text-sky-600 dark:text-sky-400",
    fond: "bg-sky-500/10 dark:bg-sky-500/20",
    icone: CompassIcon,
  },
  "badge-couronne": {
    couleur: "text-amber-500 dark:text-amber-400",
    fond: "bg-amber-500/10 dark:bg-amber-500/20",
    icone: CrownIcon,
  },
  "badge-flamme": {
    couleur: "text-orange-500 dark:text-orange-400",
    fond: "bg-orange-500/10 dark:bg-orange-500/20",
    icone: FlameIcon,
  },
  "badge-plume": {
    couleur: "text-teal-600 dark:text-teal-400",
    fond: "bg-teal-500/10 dark:bg-teal-500/20",
    icone: FeatherIcon,
  },
  "booster-xp": {
    couleur: "text-blue-600 dark:text-blue-400",
    fond: "bg-blue-500/10 dark:bg-blue-500/20",
    icone: ZapIcon,
  },
  "booster-xp-long": {
    couleur: "text-indigo-600 dark:text-indigo-400",
    fond: "bg-indigo-500/10 dark:bg-indigo-500/20",
    icone: ZapIcon,
  },
  "bouclier-ligue": {
    couleur: "text-sky-600 dark:text-sky-400",
    fond: "bg-sky-500/10 dark:bg-sky-500/20",
    icone: ShieldIcon,
  },
  "cadre-amethyste": {
    couleur: "text-purple-600 dark:text-purple-400",
    fond: "bg-purple-500/10 dark:bg-purple-500/20",
    icone: GemIcon,
  },
  "cadre-ardoise": {
    couleur: "text-blue-600 dark:text-blue-400",
    fond: "bg-blue-500/10 dark:bg-blue-500/20",
    icone: UserIcon,
  },
  "cadre-diamant": {
    couleur: "text-cyan-500 dark:text-cyan-400",
    fond: "bg-cyan-500/10 dark:bg-cyan-500/20",
    icone: SparklesIcon,
  },
  "cadre-emeraude": {
    couleur: "text-emerald-600 dark:text-emerald-400",
    fond: "bg-emerald-500/10 dark:bg-emerald-500/20",
    icone: LeafIcon,
  },
  "cadre-laurier": {
    couleur: "text-emerald-600 dark:text-emerald-400",
    fond: "bg-emerald-500/10 dark:bg-emerald-500/20",
    icone: AwardIcon,
  },
  "cadre-nebuleuse": {
    couleur: "text-indigo-600 dark:text-indigo-400",
    fond: "bg-indigo-500/10 dark:bg-indigo-500/20",
    icone: OrbitIcon,
  },
  "cadre-or": {
    couleur: "text-amber-500 dark:text-amber-400",
    fond: "bg-amber-500/10 dark:bg-amber-500/20",
    icone: CrownIcon,
  },
  "cadre-rubis": {
    couleur: "text-rose-600 dark:text-rose-400",
    fond: "bg-rose-500/10 dark:bg-rose-500/20",
    icone: FlameIcon,
  },
  "cadre-saphir": {
    couleur: "text-blue-600 dark:text-blue-400",
    fond: "bg-blue-500/10 dark:bg-blue-500/20",
    icone: DiamondIcon,
  },
  "cadre-solaire": {
    couleur: "text-amber-500 dark:text-amber-400",
    fond: "bg-amber-500/15 dark:bg-amber-500/25",
    icone: SunIcon,
  },
  "coeur-unite": {
    couleur: "text-rose-500 dark:text-rose-400",
    fond: "bg-rose-500/10 dark:bg-rose-500/20",
    icone: HeartPlusIcon,
  },
  "double-gel-serie": {
    couleur: "text-sky-600 dark:text-sky-400",
    fond: "bg-sky-500/10 dark:bg-sky-500/20",
    icone: SnowflakeIcon,
  },
  "gel-serie": {
    couleur: "text-blue-600 dark:text-blue-400",
    fond: "bg-blue-500/10 dark:bg-blue-500/20",
    icone: HourglassIcon,
  },
  "mega-booster-xp": {
    couleur: "text-violet-600 dark:text-violet-400",
    fond: "bg-violet-500/10 dark:bg-violet-500/20",
    icone: RocketIcon,
  },
  "offre-jour": {
    couleur: "text-blue-600 dark:text-blue-400",
    fond: "bg-blue-500/10 dark:bg-blue-500/20",
    icone: GiftIcon,
  },
  "recharge-coeurs": {
    couleur: "text-rose-500 dark:text-rose-400",
    fond: "bg-rose-500/10 dark:bg-rose-500/20",
    icone: HeartIcon,
  },
  "titre-assidu": {
    couleur: "text-blue-600 dark:text-blue-400",
    fond: "bg-blue-500/10 dark:bg-blue-500/20",
    icone: BookOpenIcon,
  },
  "titre-curieux": {
    couleur: "text-amber-500 dark:text-amber-400",
    fond: "bg-amber-500/10 dark:bg-amber-500/20",
    icone: LightbulbIcon,
  },
  "titre-erudit": {
    couleur: "text-emerald-600 dark:text-emerald-400",
    fond: "bg-emerald-500/10 dark:bg-emerald-500/20",
    icone: GraduationCapIcon,
  },
  "titre-legende": {
    couleur: "text-amber-500 dark:text-amber-400",
    fond: "bg-amber-500/15 dark:bg-amber-500/25",
    icone: TrophyIcon,
  },
  "titre-maitre-quiz": {
    couleur: "text-purple-600 dark:text-purple-400",
    fond: "bg-purple-500/10 dark:bg-purple-500/20",
    icone: MedalIcon,
  },
};

export function InsigneQuizzly({
  className,
  id,
}: {
  className?: string;
  id: string | null | undefined;
}) {
  if (!id) {
    return null;
  }
  const conf = ICONES_ARTICLES[id] ?? {
    couleur: "text-q-level",
    fond: "bg-q-level/15",
    icone: SparklesIcon,
  };
  const Icone = conf.icone;
  const label = libelleArticle(id) ?? id;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full p-1",
        conf.fond,
        conf.couleur,
        className
      )}
      title={label}
    >
      <Icone className="size-3.5" />
    </span>
  );
}

export function VignetteArticle({ id }: { id: string }) {
  const conf = ICONES_ARTICLES[id] ?? {
    couleur: "text-blue-600 dark:text-blue-400",
    fond: "bg-blue-500/10 dark:bg-blue-500/20",
    icone: SparklesIcon,
  };
  const Icone = conf.icone;

  return (
    <div
      className={cn(
        "flex size-20 sm:size-24 items-center justify-center rounded-3xl transition-transform duration-200 group-hover:scale-105",
        conf.fond,
        conf.couleur
      )}
    >
      <Icone className="size-10 sm:size-12 stroke-[2.2]" />
    </div>
  );
}
