"use client";

import {
  GaugeIcon as Gauge,
  LayersIcon as Layers,
  RocketIcon as Rocket,
  SparklesIcon as Sparkles,
} from "@mdevs/icons";
import type { StepDef } from "./types";

export const MAIN_STEPS: StepDef[] = [
  {
    description:
      "Votre compte est prêt. En quelques instants, découvrez les modèles, les limites de votre forfait et les applications mAI.",
    icon: Sparkles,
    id: "welcome",
    title: "Bienvenue",
    titleAccent: "sur mAI",
  },
  {
    description:
      "Le catalogue présente les modèles mAI, ceux qui fonctionnent dans le navigateur et ceux qui s'installent sur votre ordinateur.",
    icon: Layers,
    id: "models-hub",
    title: "Catalogue des modèles",
    titleAccent: "pour tous les usages",
  },
  {
    description:
      "Chaque forfait fixe des limites pour les requêtes, les images, l'audio et le stockage. La page Tarifs détaille ces limites.",
    icon: Gauge,
    id: "quotas",
    title: "Les limites de votre forfait",
    titleAccent: "en clair",
  },
  {
    ctaAction: "goModels",
    ctaLabel: "Explorer les modèles",
    description:
      "Parcourez le catalogue des modèles et retrouvez les applications mAI. L'assistance reste accessible à tout moment.",
    icon: Rocket,
    id: "finish",
    title: "Prêt à démarrer",
    titleAccent: "sur mAI.",
  },
];
