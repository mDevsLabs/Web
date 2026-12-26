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
import { libelleArticle, type ShopItem } from "@/lib/quizzly/shop";
import { cn } from "@/lib/utils";

type IconeType = ComponentType<{ className?: string }>;

const ICONES_ARTICLES: Record<
  string,
  { icone: IconeType; fond: string; couleur: string }
> = {
  "badge-atome": {
    couleur: "text-info",
    fond: "bg-info/15",
    icone: AtomIcon,
  },
  "badge-boussole": {
    couleur: "text-q-quest",
    fond: "bg-q-quest/15",
    icone: CompassIcon,
  },
  "badge-couronne": {
    couleur: "text-warning",
    fond: "bg-warning/15",
    icone: CrownIcon,
  },
  "badge-flamme": {
    couleur: "text-q-streak",
    fond: "bg-q-streak/15",
    icone: FlameIcon,
  },
  "badge-plume": {
    couleur: "text-q-path",
    fond: "bg-q-path/15",
    icone: FeatherIcon,
  },
  "booster-xp": {
    couleur: "text-q-level",
    fond: "bg-q-level/15",
    icone: ZapIcon,
  },
  "booster-xp-long": {
    couleur: "text-q-level",
    fond: "bg-q-level/15",
    icone: ZapIcon,
  },
  "bouclier-ligue": {
    couleur: "text-info",
    fond: "bg-info/15",
    icone: ShieldIcon,
  },
  "cadre-amethyste": {
    couleur: "text-q-gem",
    fond: "bg-q-gem/15",
    icone: GemIcon,
  },
  "cadre-ardoise": {
    couleur: "text-q-level",
    fond: "bg-q-level/15",
    icone: UserIcon,
  },
  "cadre-diamant": {
    couleur: "text-info",
    fond: "bg-info/15",
    icone: SparklesIcon,
  },
  "cadre-emeraude": {
    couleur: "text-success",
    fond: "bg-success/15",
    icone: LeafIcon,
  },
  "cadre-laurier": {
    couleur: "text-q-xp",
    fond: "bg-q-xp/15",
    icone: AwardIcon,
  },
  "cadre-nebuleuse": {
    couleur: "text-q-gem",
    fond: "bg-q-gem/15",
    icone: OrbitIcon,
  },
  "cadre-or": {
    couleur: "text-warning",
    fond: "bg-warning/15",
    icone: CrownIcon,
  },
  "cadre-rubis": {
    couleur: "text-q-heart",
    fond: "bg-q-heart/15",
    icone: FlameIcon,
  },
  "cadre-saphir": {
    couleur: "text-q-level",
    fond: "bg-q-level/15",
    icone: DiamondIcon,
  },
  "cadre-solaire": {
    couleur: "text-q-streak",
    fond: "bg-q-streak/15",
    icone: SunIcon,
  },
  "coeur-unite": {
    couleur: "text-q-heart",
    fond: "bg-q-heart/15",
    icone: HeartPlusIcon,
  },
  "double-gel-serie": {
    couleur: "text-info",
    fond: "bg-info/15",
    icone: SnowflakeIcon,
  },
  "gel-serie": {
    couleur: "text-info",
    fond: "bg-info/15",
    icone: HourglassIcon,
  },
  "mega-booster-xp": {
    couleur: "text-q-shop",
    fond: "bg-q-shop/15",
    icone: RocketIcon,
  },
  "offre-jour": {
    couleur: "text-q-level",
    fond: "bg-q-level/15",
    icone: GiftIcon,
  },
  "recharge-coeurs": {
    couleur: "text-q-heart",
    fond: "bg-q-heart/15",
    icone: HeartIcon,
  },
  "titre-assidu": {
    couleur: "text-q-level",
    fond: "bg-q-level/15",
    icone: BookOpenIcon,
  },
  "titre-curieux": {
    couleur: "text-warning",
    fond: "bg-warning/15",
    icone: LightbulbIcon,
  },
  "titre-erudit": {
    couleur: "text-success",
    fond: "bg-success/15",
    icone: GraduationCapIcon,
  },
  "titre-legende": {
    couleur: "text-q-streak",
    fond: "bg-q-streak/15",
    icone: TrophyIcon,
  },
  "titre-maitre-quiz": {
    couleur: "text-q-gem",
    fond: "bg-q-gem/15",
    icone: MedalIcon,
  },
};

export function InsigneQuizzly({
  className,
  extraItems,
  id,
}: {
  className?: string;
  extraItems?: readonly ShopItem[];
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
  const label = libelleArticle(id, extraItems) ?? id;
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
    couleur: "text-q-level",
    fond: "bg-q-level/15",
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
