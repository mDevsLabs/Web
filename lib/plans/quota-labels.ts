import { normalizeTierKey, type TierKey } from "@/lib/plans/tier-limits";

/**
 * Libellés qualitatifs des quotas IA par forfait.
 *
 * Source unique partagée entre le Site (/site/pricing), mAI Assistant,
 * l'onboarding et la documentation publique : les valeurs numériques exactes
 * restent confinées à l'enforcement serveur dans `lib/plans/tier-limits.ts`.
 */

export type TierQuotaLabels = {
  /** Libellé qualitatif pour l'utilisation IA (Chat & Agent). */
  chat: string;
  /** Note courte affichée en complément sur les cartes ou tableaux. */
  shortNote: string;
  /** Libellé qualitatif pour la synthèse vocale (Audio / TTS). */
  speech: string;
};

export const TIER_QUOTA_LABELS: Record<TierKey, TierQuotaLabels> = {
  free: {
    chat: "Limites standard",
    shortNote: "Renouvellement hebdomadaire",
    speech: "Limites standard",
  },
  max: {
    chat: "Limites maximales",
    shortNote: "Usage intensif sans compromis",
    speech: "Limites maximales",
  },
  plus: {
    chat: "Limites élevées",
    shortNote: "Capacités étendues chaque semaine",
    speech: "Limites élevées",
  },
  pro: {
    chat: "Limites très élevées",
    shortNote: "Confort quotidien soutenu",
    speech: "Limites très élevées",
  },
};

export function getTierQuotaLabels(tier?: string | null): TierQuotaLabels {
  return TIER_QUOTA_LABELS[normalizeTierKey(tier)];
}

export function getTierChatQuotaLabel(tier?: string | null): string {
  return getTierQuotaLabels(tier).chat;
}

export function getTierSpeechQuotaLabel(tier?: string | null): string {
  return getTierQuotaLabels(tier).speech;
}
