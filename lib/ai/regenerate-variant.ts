import { z } from "zod";

/**
 * Variantes partagées pour toutes les actions « Réessayer / Régénérer » sur
 * les réponses IA (Chat, Agent/Plan, May et Vibe mAI Studio).
 */

export const REGENERATE_VARIANTS = ["default", "shorter", "longer"] as const;
export type RegenerateVariant = (typeof REGENERATE_VARIANTS)[number];

export const REGENERATE_VARIANT_SCHEMA = z.enum(REGENERATE_VARIANTS);

export type RegenerateVariantOption = {
  description: string;
  id: RegenerateVariant;
  label: string;
};

export const REGENERATE_VARIANT_OPTIONS: readonly RegenerateVariantOption[] = [
  {
    description: "Générer une nouvelle réponse équivalente",
    id: "default",
    label: "Réessayer",
  },
  {
    description: "Version plus concise et directe",
    id: "shorter",
    label: "Plus court",
  },
  {
    description: "Version plus détaillée et développée",
    id: "longer",
    label: "Plus long",
  },
];

export function normalizeRegenerateVariant(
  value?: string | null
): RegenerateVariant {
  if (value === "shorter" || value === "longer") {
    return value;
  }
  return "default";
}

export function getRegenerateVariantInstruction(
  variant?: RegenerateVariant | null
): string | null {
  if (variant === "shorter") {
    return "[CONSIGNE DE RÉGÉNÉRATION] Reformule ta réponse de façon nettement plus courte, concise et directe, en allant droit à l'essentiel.";
  }
  if (variant === "longer") {
    return "[CONSIGNE DE RÉGÉNÉRATION] Développe davantage ta réponse avec plus de détails, d'exemples concrets et d'explications structurées.";
  }
  return null;
}
