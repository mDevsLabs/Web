import type { CanonicalTier } from "@/lib/auth/plan";

export type ModelCapabilities = {
  tools: boolean;
  vision: boolean;
  image: boolean;
  file: boolean;
  reasoning: boolean;
};

/**
 * Métadonnées publiques d'un modèle temporaire / promotionnel.
 *
 * Aucun champ sensible ou d'infrastructure (URL amont, clé API, en-têtes ou
 * identifiant amont) ne figure ici : cet objet est exposé par `/api/models`.
 */
export type ChatModelPromo = {
  /** Libellé court affiché sur le badge du sélecteur (ex. « Promo »). */
  badgeLabel: string;
  /** Horodatage ISO 8601 UTC de fin de disponibilité (exclusif). */
  expiresAt: string;
  /** Forfait minimal requis (`free`, `plus`, `pro`, `max`). */
  minTier: CanonicalTier;
  /** Horodatage ISO 8601 UTC de début de disponibilité (inclusif). */
  startsAt: string;
};

/**
 * Capacités de réflexion déclarées par le fournisseur pour ce modèle.
 *
 * Relevé tel quel sur `GET /v1/models` (models.ts) : la forme est celle
 * d'OpenRouter, et chaque champ est facultatif — `supported_efforts` manque
 * notamment sur les modèles qui raisonnent sans exposer de niveaux
 * (ex. `minimax/minimax-m3`, alias mAI-2-Mini).
 */
export type ChatModelReasoning = {
  /** Le modèle ne peut pas produire de réponse sans raisonner. */
  mandatory?: boolean;
  /** La réflexion est-elle active par défaut chez ce fournisseur ? */
  default_enabled?: boolean;
  /** Niveau appliqué en l'absence de choix explicite. */
  default_effort?: string;
  /** Niveaux réellement acceptés, du plus intense au plus faible. */
  supported_efforts?: string[];
};

export type ChatModel = {
  id: string;
  name: string;
  provider: string;
  fournisseur?: string;
  description: string;
  maxContext?: number;
  maxOutput?: number;
  isFree?: boolean;
  promo?: ChatModelPromo;
  architecture?: {
    modality?: string;
    input_modalities?: string[];
    output_modalities?: string[];
    [key: string]: any;
  };
  reasoning?: ChatModelReasoning | null;
  supported_parameters?: string[];
};
