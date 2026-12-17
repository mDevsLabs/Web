"use client";

import {
  GaugeIcon as Gauge,
  RocketIcon as Rocket,
  SparklesIcon as Sparkles,
} from "@mdevs/icons";
import type { StepDef } from "./types";

export const UPGRADE_STEPS: StepDef[] = [
  {
    description:
      "Votre nouveau forfait est actif. Découvrez vos nouvelles limites.",
    icon: Sparkles,
    id: "unlock",
    title: "Forfait débloqué",
    titleAccent: "félicitations",
  },
  {
    description:
      "Les limites de requêtes, d'images, d'audio et de stockage augmentent avec votre nouveau forfait.",
    icon: Gauge,
    id: "quotas-up",
    title: "Nouvelles limites",
    titleAccent: "plus généreuses",
  },
  {
    ctaAction: "goModels",
    ctaLabel: "Explorer les modèles",
    description:
      "Parcourez le catalogue des modèles. La page Tarifs présente les limites de votre forfait.",
    icon: Rocket,
    id: "next",
    title: "À vous de jouer",
    titleAccent: "explorez",
  },
];
