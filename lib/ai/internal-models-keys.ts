/**
 * Définitions pures des modèles internes masqués configurés en base
 * (`InternalModelConfig`).
 *
 * Aucun import `server-only` afin de pouvoir être partagé entre le runtime
 * Next.js, les migrations (`lib/db/migrate.ts`) et le CLI (`scripts/admin.ts`).
 */

export const INTERNAL_MODEL_KEYS = [
  "search_default",
  "may_main",
  "may_fast",
  "pages_default",
  "site_assistant",
  "research_planner",
  "research_analyst",
  "research_writer",
  "voice_tts",
  "voice_stt",
] as const;

export type InternalModelKey = (typeof INTERNAL_MODEL_KEYS)[number];

export interface InternalModelDefinition {
  description: string;
  /** Repli technique silencieux tant que la clé n'est pas configurée en base. */
  fallbackModelId: string;
  key: InternalModelKey;
  label: string;
}

export const INTERNAL_MODEL_DEFINITIONS: Record<
  InternalModelKey,
  InternalModelDefinition
> = {
  may_fast: {
    description:
      "Modèle OpenRouter léger de May (petits messages et réactions emoji).",
    fallbackModelId: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    key: "may_fast",
    label: "May (modèle rapide)",
  },
  may_main: {
    description:
      "Modèle OpenRouter principal de May (conversation, tâches, briefings).",
    fallbackModelId: "nvidia/nemotron-3.5-super-vl:free",
    key: "may_main",
    label: "May (modèle principal)",
  },
  pages_default: {
    description: "Modèle OpenRouter imposé pour l'assistant dans Pages.",
    fallbackModelId: "mai-2.5-omni",
    key: "pages_default",
    label: "Pages (assistant d'édition)",
  },
  research_analyst: {
    description:
      "Modèle interne invisible d'analyse et de synthèse par angle (Deep Research).",
    fallbackModelId: "mai-2.5-omni",
    key: "research_analyst",
    label: "Deep Research (analyse)",
  },
  research_planner: {
    description:
      "Modèle interne invisible de planification et décomposition (Deep Research).",
    fallbackModelId: "mai-2.5-omni",
    key: "research_planner",
    label: "Deep Research (planification)",
  },
  research_writer: {
    description:
      "Modèle interne invisible de rédaction finale du rapport sourcé (Deep Research).",
    fallbackModelId: "mai-2.5-omni",
    key: "research_writer",
    label: "Deep Research (rédaction)",
  },
  search_default: {
    description:
      "Modèle OpenRouter utilisé par défaut pour les synthèses et suivis Search.",
    fallbackModelId: "mai-2.5-omni",
    key: "search_default",
    label: "mAI Search (synthèse par défaut)",
  },
  site_assistant: {
    description: "Modèle OpenRouter de l'assistant public éphémère sur /site.",
    fallbackModelId: "openai/gpt-6-luna",
    key: "site_assistant",
    label: "mAI Assistant (/site)",
  },
  voice_stt: {
    description:
      "Modèle OpenRouter principal de transcription vocale pour mAI Voice.",
    fallbackModelId: "fish-audio/transcribe-2-pro:free",
    key: "voice_stt",
    label: "mAI Voice (transcription STT)",
  },
  voice_tts: {
    description:
      "Modèle OpenRouter principal de synthèse vocale pour mAI Voice.",
    fallbackModelId: "fish-audio/s3-pro:free",
    key: "voice_tts",
    label: "mAI Voice (synthèse vocale TTS)",
  },
};

export const INTERNAL_MODEL_LIST: readonly InternalModelDefinition[] =
  INTERNAL_MODEL_KEYS.map((key) => INTERNAL_MODEL_DEFINITIONS[key]);

export function isInternalModelKey(value: string): value is InternalModelKey {
  return (INTERNAL_MODEL_KEYS as readonly string[]).includes(value);
}

/**
 * Validation syntaxique minimale d'un ID OpenRouter saisi par un administrateur.
 * Retourne `null` si valide, sinon un message d'erreur en français.
 */
export function validateInternalOpenRouterModelId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "L'identifiant OpenRouter ne peut pas être vide.";
  }
  if (/\s/.test(trimmed)) {
    return "L'identifiant OpenRouter ne doit pas contenir d'espaces.";
  }
  if (!trimmed.includes("/")) {
    return "L'identifiant OpenRouter doit suivre le format fournisseur/modèle (ex. openai/gpt-4o-mini).";
  }
  if (trimmed.startsWith("~")) {
    return "Les identifiants commençant par « ~ » ne sont pas autorisés.";
  }
  if (trimmed.toLowerCase().includes(":latest")) {
    return "Les identifiants contenant « :latest » ne sont pas autorisés.";
  }
  if (trimmed.toLowerCase().startsWith("openrouter/")) {
    return "Les identifiants commençant par « openrouter/ » ne sont pas autorisés.";
  }
  return null;
}
