/**
 * Source unique de vérité pour la configuration éditoriale et de navigation
 * du site officiel mAI (`/site`).
 *
 * Module sans dépendance serveur (client-safe) : partagé entre les pages,
 * l'en-tête, le pied de page, la recherche, le catalogue de modèles et
 * la section communauté afin d'éviter toute duplication de libellés, URLs ou
 * statistiques codées en dur.
 */

import { getAppCopyright, LEGAL_LINKS } from "@/lib/constants";
import { modelsData } from "@/lib/site/models-data";

export type ModelStatus = "stable" | "preview" | "soon";

export const SITE_BRAND = {
  copyright: getAppCopyright(),
  ctaPrimaryHref: "/",
  ctaPrimaryLabel: "Essayez mAI",
  ctaSecondaryHref: "/models",
  ctaSecondaryLabel: "Découvrir les modèles",
  name: "mAI",
} as const;

export const SITE_LABELS = {
  changelog: "Notes de version",
  docs: "Documentation",
  downloads: "Téléchargements",
  home: "Accueil",
  models: "Modèles",
  news: "Actualités",
  pricing: "Tarifs",
  support: "Assistance",
} as const;

export type CommunityLinkId =
  | "discord"
  | "github"
  | "huggingface"
  | "instagram"
  | "ollama"
  | "x"
  | "youtube";

export interface CommunityLink {
  group: "community" | "models";
  href: string;
  id: CommunityLinkId;
  name: string;
}

/**
 * Source unique des liens communautaires officiels (7 liens existants).
 */
export const COMMUNITY_LINKS: readonly CommunityLink[] = [
  {
    group: "community",
    href: "https://github.com/mDevsLabs",
    id: "github",
    name: "GitHub",
  },
  {
    group: "community",
    href: "https://discord.gg/invite/fV7zwdGPpY",
    id: "discord",
    name: "Discord",
  },
  {
    group: "community",
    href: "https://x.com/mDevsLabs",
    id: "x",
    name: "X",
  },
  {
    group: "community",
    href: "https://instagram.com/mDevsLabs",
    id: "instagram",
    name: "Instagram",
  },
  {
    group: "community",
    href: "https://youtube.com/@mDevsLabs",
    id: "youtube",
    name: "YouTube",
  },
  {
    group: "models",
    href: "https://ollama.com/mDevsLabs",
    id: "ollama",
    name: "Ollama",
  },
  {
    group: "models",
    href: "https://huggingface.co/mDevsLabs",
    id: "huggingface",
    name: "Hugging Face",
  },
] as const;

export const PRIMARY_COMMUNITY_LINKS = COMMUNITY_LINKS.filter(
  (link) => link.id === "github" || link.id === "discord"
);

/**
 * Liens légaux dérivés de `LEGAL_LINKS` (`lib/constants.ts`), en chemins
 * relatifs compatibles avec le routeur `@/components/site/router`.
 */
export const LEGAL_SITE_LINKS = LEGAL_LINKS.map((item) => ({
  href: item.href.replace(/^\/site/, "") || "/",
  label:
    item.label === "Politique de confidentialité"
      ? "Confidentialité"
      : item.label,
}));

export const MODEL_SERIES = [
  {
    description:
      "Génération actuelle de mAI : 3 modèles cloud (1 million de tokens de contexte) et 3 modèles open source (256K), tous compatibles images et outils.",
    id: "mai-3",
    label: "mAI-3",
    prefix: "mai-3-",
    status: "stable" as ModelStatus,
  },
  {
    description:
      "Génération cloud précédente : raisonnement approfondi, code et utilisation autonome de l'ordinateur sur un contexte d'un million de tokens.",
    id: "mai-2.5",
    label: "mAI-2.5",
    prefix: "mai-2.5-",
    status: "stable" as ModelStatus,
  },
  {
    description:
      "Modèles cloud polyvalents avec contexte d'un million de tokens, texte et images.",
    id: "mai-2",
    label: "mAI-2",
    prefix: "mai-2",
    status: "stable" as ModelStatus,
  },
  {
    description:
      "Modèles open-weights multimodaux (4B, 9B, 27B) avec vision, raisonnement et outils, utilisables en local et dans le cloud mAI.",
    id: "mai-1.5",
    label: "mAI-1.5",
    prefix: "mai-1.5-",
    status: "stable" as ModelStatus,
  },
  {
    description:
      "Modèles open-weights (3B, 9B, 33B) utilisables en local et dans le cloud mAI.",
    id: "mai-1.2",
    label: "mAI-1.2",
    prefix: "mai-1.2-",
    status: "stable" as ModelStatus,
  },
  {
    description:
      "Première génération open-weights de mAI (3B et 12B), utilisable en local et dans le cloud mAI.",
    id: "mai-1",
    label: "mAI-1",
    prefix: "mai-1",
    status: "stable" as ModelStatus,
  },
] as const;

export function getModelSeriesId(modelId: string): string {
  if (modelId.startsWith("mai-3")) return "mai-3";
  if (modelId.startsWith("mai-2.5")) return "mai-2.5";
  if (modelId.startsWith("mai-2")) return "mai-2";
  if (modelId.startsWith("mai-1.5")) return "mai-1.5";
  if (modelId.startsWith("mai-1.2")) return "mai-1.2";
  return "mai-1";
}

export function getModelStatus(_modelId: string): ModelStatus {
  // Décision 1.0.0 sur canary : mAI-3 et les générations publiées sont stables.
  return "stable";
}

export function getModelStats() {
  const total = modelsData.length;
  const cloudCount = modelsData.filter((m) => m.cloud).length;
  const localCount = modelsData.filter((m) => !m.cloud).length;
  const currentGenCount = modelsData.filter((m) =>
    m.id.startsWith("mai-3")
  ).length;
  const visionCount = modelsData.filter((m) => m.vision).length;
  const hasOneMillion = modelsData.some((m) => m.context === "1M");

  return {
    cloudCount,
    currentGenCount,
    localCount,
    maxContextLabel: hasOneMillion ? "1M" : "256K",
    total,
    visionCount,
  };
}
