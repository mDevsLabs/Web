import { isPaidTier } from "@/lib/auth/plan";

/**
 * Règles pures d'identification et d'accès par forfait pour les modèles mAI
 * hébergés sur le serveur Instabox (`fournisseur = "mai-api"`).
 *
 * Module volontairement sans dépendance serveur ni base de données : partagé
 * entre les routes API (Chat, Agent, Pages, Quizzly), la construction
 * du catalogue serveur et les tests unitaires.
 */

export const INSTABOX_FOURNISSEUR = "mai-api" as const;

const KNOWN_INSTABOX_CANONICAL_IDS: Record<string, string> = {
  "mai-1": "mAI-1",
  "mai-1-light": "mAI-1-Light",
  "mai-1.2-apex": "mAI-1.2-Apex",
  "mai-1.2-light": "mAI-1.2-Light",
  "mai-1.2-opal": "mAI-1.2-Opal",
  "mai-1.5-apex": "mAI-1.5-Apex",
  "mai-1.5-light": "mAI-1.5-Light",
  "mai-1.5-opal": "mAI-1.5-Opal",
  "mai-3-coder-oss": "mAI-3-Coder-OSS",
  "mai-3-omni-oss": "mAI-3-Omni-OSS",
  "mai-3-oss": "mAI-3-OSS",
};

function stripProviderPrefix(modelId: string): string {
  return modelId
    .trim()
    .replace(/^~+/, "")
    .replace(/^mdevslabs\//i, "");
}

/**
 * Identifie les familles historiques mAI-1 / mAI-1.2 / mAI-1.5 exécutées dans
 * le cloud via Instabox. Les modèles dynamiques découverts plus tard sur
 * `GET /v1/models` sont reconnus via `fournisseur = "mai-api"` ou le cache
 * dynamique serveur.
 */
export function isInstaboxFamilyModelId(
  modelId: string | null | undefined
): boolean {
  if (typeof modelId !== "string") {
    return false;
  }
  const stripped = stripProviderPrefix(modelId).toLowerCase();
  return (
    /^mai-1(?:\.\d+)?(?:$|-|:)/.test(stripped) ||
    /^mai-3-(?:oss|omni-oss|coder-oss)(?:$|:)/.test(stripped)
  );
}

/**
 * Restitue l'identifiant canonique attendu par l'API Instabox pour les modèles
 * historiques connus (ex. `mai-1.2-light` → `mAI-1.2-Light`), ou renvoie
 * l'identifiant brut nettoyé pour tout modèle dynamique.
 */
export function toCanonicalInstaboxModelId(modelId: string): string {
  const trimmed = modelId.trim();
  const stripped = stripProviderPrefix(trimmed).toLowerCase();
  return KNOWN_INSTABOX_CANONICAL_IDS[stripped] ?? trimmed;
}

/**
 * Détermine si un modèle Instabox est accessible gratuitement (tous les
 * forfaits, badge « Gratuit ») ou réservé aux abonnés Plus, Pro et Max.
 *
 * Règle métier :
 * - Les variantes `-Light` (ex. `mAI-1-Light`, `mAI-1.2-Light`, `mAI-1.5-Light`
 *   ou tout futur modèle `-Light` / `:free`) sont gratuites pour tous.
 * - `mAI-1`, les variantes `*-Apex` et `*-Opal`, ainsi que tout nouveau modèle
 *   non-Light installé dynamiquement sur Instabox sont réservés aux forfaits
 *   payants (`plus`, `pro`, `max`), sauf surcharge `overrides.isFree` en base.
 */
export function isInstaboxFreeModelId(
  modelId: string | null | undefined
): boolean {
  if (typeof modelId !== "string") {
    return false;
  }
  const normalized = stripProviderPrefix(modelId).toLowerCase();
  if (!normalized) {
    return false;
  }
  if (normalized.endsWith(":free")) {
    return true;
  }
  if (/^mai-3-omni-oss(?:$|:)/.test(normalized)) {
    return true;
  }
  if (/^mai-3-(?:oss|coder-oss)(?:$|:)/.test(normalized)) {
    return false;
  }
  return (
    /(?:^|-)light(?:$|:|-)/.test(normalized) &&
    !/(?:^|-)apex(?:$|:|-)/.test(normalized) &&
    !/(?:^|-)opal(?:$|:|-)/.test(normalized)
  );
}

/**
 * Indique si un modèle Instabox doit être restreint aux forfaits payants.
 */
export function isInstaboxPaidOnlyModelId(
  modelId: string | null | undefined,
  fournisseur?: string | null
): boolean {
  if (typeof modelId !== "string" || !modelId.trim()) {
    return false;
  }
  const isInstabox =
    fournisseur === INSTABOX_FOURNISSEUR || isInstaboxFamilyModelId(modelId);
  if (!isInstabox) {
    return false;
  }
  return !isInstaboxFreeModelId(modelId);
}

/**
 * Contrôle d'accès serveur unifié pour un modèle Instabox et un forfait donné.
 * Fail-safe : un forfait inconnu ou absent est traité comme `free`.
 */
export function isInstaboxModelAccessAllowed(params: {
  modelId: string;
  tier?: string | null;
  fournisseur?: string | null;
  isFreeOverride?: boolean;
}): boolean {
  const normalizedTier = (params.tier || "free").toLowerCase().trim();
  if (isPaidTier(normalizedTier)) {
    return true;
  }
  if (typeof params.isFreeOverride === "boolean") {
    return params.isFreeOverride;
  }
  if (
    params.fournisseur === INSTABOX_FOURNISSEUR ||
    isInstaboxFamilyModelId(params.modelId)
  ) {
    return isInstaboxFreeModelId(params.modelId);
  }
  return true;
}
