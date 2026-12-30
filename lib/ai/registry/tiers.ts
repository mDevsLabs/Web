import { isInstaboxModelAccessAllowed } from "@/lib/ai/instabox-access";
import type { ChatModel } from "@/lib/ai/models";
import { isHiddenBackingModelId } from "@/lib/ai/openrouter-models";
import {
  isPromoWindowActive,
  minTierToModelTierAccess,
  PROMO_FOURNISSEUR,
} from "@/lib/ai/promo-models-shared";
import {
  type CanonicalTier,
  isPaidTier,
  type PaidTier,
  tierMeetsMinimum,
} from "@/lib/auth/plan";

// Accès par forfait : "all" signifie « disponible pour tous les forfaits ».
// Le catalogue /v1/models est déjà filtré par le backend mAI selon la clé de
// l'utilisateur ; ces règles servent de garde côté Agent et Chat (le client ne
// fait jamais autorité) et alimentent l'UI du sélecteur de modèle.
export type ModelTierAccess = PaidTier[] | "all";

const PAID_ONLY_TIERS: PaidTier[] = ["plus", "pro", "max"];

export const MODEL_TIER_ACCESS_OVERRIDES: Record<string, ModelTierAccess> = {
  "mai-3-apex": PAID_ONLY_TIERS,
  "mai-3-coder-oss": PAID_ONLY_TIERS,
  "mai-3-opal": PAID_ONLY_TIERS,
  "mai-3-oss": PAID_ONLY_TIERS,
  "mdevslabs/mai-3-apex": PAID_ONLY_TIERS,
  "mdevslabs/mai-3-coder-oss": PAID_ONLY_TIERS,
  "mdevslabs/mai-3-opal": PAID_ONLY_TIERS,
  "mdevslabs/mai-3-oss": PAID_ONLY_TIERS,
};

export function getModelTierAccess(
  modelId: string,
  minTier?: CanonicalTier | null
): ModelTierAccess {
  if (minTier) {
    return minTierToModelTierAccess(minTier);
  }
  const normalized = modelId.toLowerCase().trim();
  return (
    MODEL_TIER_ACCESS_OVERRIDES[modelId] ??
    MODEL_TIER_ACCESS_OVERRIDES[normalized] ??
    MODEL_TIER_ACCESS_OVERRIDES[normalized.replace(/^mdevslabs\//, "")] ??
    "all"
  );
}

export function isModelAllowedForTier(
  modelId: string,
  tier: string | null | undefined,
  options?: {
    fournisseur?: string | null;
    isFree?: boolean;
    minTier?: CanonicalTier | null;
    promo?: ChatModel["promo"] | null;
  }
): boolean {
  if (isHiddenBackingModelId(modelId)) {
    return false;
  }
  if (options?.promo && !isPromoWindowActive(options.promo)) {
    return false;
  }
  const effectiveMinTier = options?.minTier ?? options?.promo?.minTier ?? null;
  if (effectiveMinTier) {
    return tierMeetsMinimum(tier, effectiveMinTier);
  }
  if (options?.fournisseur === PROMO_FOURNISSEUR) {
    return options.isFree ? true : isPaidTier(tier);
  }
  const access = getModelTierAccess(modelId);
  if (access !== "all") {
    const normalized = (tier || "free").toLowerCase().trim();
    if (!isPaidTier(normalized)) {
      return false;
    }
    return access.includes(normalized as PaidTier);
  }
  return isInstaboxModelAccessAllowed({
    fournisseur: options?.fournisseur,
    isFreeOverride: options?.isFree,
    modelId,
    tier,
  });
}

export function filterModelsForTier(
  models: ChatModel[],
  tier: string | null | undefined
): ChatModel[] {
  return models.filter((model) =>
    isModelAllowedForTier(model.id, tier, {
      fournisseur: model.fournisseur,
      isFree: model.isFree,
      minTier: model.promo?.minTier ?? null,
      promo: model.promo ?? null,
    })
  );
}
