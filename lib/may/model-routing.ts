import {
  MAY_FAST_MODEL_ID,
  MAY_INTERNAL_MODEL_ID,
  validateSingleUnicodeEmoji,
} from "@/lib/may/contracts";

/**
 * Routage interne de May vers le modèle léger (`MAY_FAST_MODEL_ID`) pour les
 * petits messages conversationnels et l'analyse des réponses de réaction emoji.
 *
 * Ce module reste pur (sans dépendance base de données ni `server-only`) pour
 * être testé directement en unitaire.
 */

export const MAY_SMALL_MESSAGE_MAX_CHARS = 180;
export const MAY_SMALL_MESSAGE_MAX_WORDS = 30;

const HEAVY_INTENT_RE =
  /\b(ordinateur|machine\s+virtuelle|virtuel(?:le)?|vm|sandbox|navig(?:ue|uer|ation)|navigateur|chromium|terminal|shell|bash|linux|python|node\.?js|capture|télécharge(?:r)?|exécute(?:r)?|site\s+web|url|http|https|pdf|csv|docx|xlsx|fichier|documents?|plugin|plugins|briefing|rattrapage|tâche|tache|planifie|rappel|programme|cron|veille|analyse\s+(?:approfondie|complète|détaillée)|résume\s+le\s+document|écris\s+un\s+(?:code|script|article|rapport)|code|script|débog|refactor)\b/i;

/**
 * Détermine si un tour utilisateur correspond à un petit message simple qui
 * bénéficie de la latence réduite de `MAY_FAST_MODEL_ID`.
 */
export function isSmallMayMessage(params: {
  attachmentCount?: number;
  text: string;
}): boolean {
  if ((params.attachmentCount ?? 0) > 0) {
    return false;
  }
  const trimmed = params.text.trim();
  if (!trimmed || trimmed.length > MAY_SMALL_MESSAGE_MAX_CHARS) {
    return false;
  }
  if (trimmed.includes("\n\n") || trimmed.includes("```")) {
    return false;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length > MAY_SMALL_MESSAGE_MAX_WORDS) {
    return false;
  }
  if (HEAVY_INTENT_RE.test(trimmed)) {
    return false;
  }
  return true;
}

/** Sélectionne le modèle backing adapté au message courant de May. */
export function selectMayTurnModel(params: {
  attachmentCount?: number;
  text: string;
}): {
  isSmallMessage: boolean;
  modelId: string;
} {
  const isSmallMessage = isSmallMayMessage(params);
  return {
    isSmallMessage,
    modelId: isSmallMessage ? MAY_FAST_MODEL_ID : MAY_INTERNAL_MODEL_ID,
  };
}

/**
 * Extrait un unique emoji Unicode valide depuis la réponse JSON (ou texte brut)
 * produite par le modèle de réaction emoji.
 */
export function parseMayReactionModelOutput(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return null;
  }

  const jsonMatch = trimmed.match(/\{[\s\S]*?\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as { emoji?: unknown };
      if (parsed.emoji === null || parsed.emoji === undefined) {
        return null;
      }
      return validateSingleUnicodeEmoji(parsed.emoji);
    } catch {
      // Poursuit avec l'extraction directe d'emoji en repli.
    }
  }

  if (/^(null|none|aucun|rien)$/i.test(trimmed)) {
    return null;
  }

  return validateSingleUnicodeEmoji(trimmed);
}
