import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";

/**
 * Logique pure (client-safe & testable) de la comparaison côte-à-côte de deux
 * modèles dans le chat (Lot I).
 *
 * Calcule le double décompte estimé avant tout appel fournisseur :
 * - si le quota restant ne couvre pas les deux runs mais couvre un seul run,
 *   retourne `canRunSingle: true` pour proposer le run simple ;
 * - si le quota ne couvre aucun run, refuse avant tout appel provider.
 */

const BASE_OUTPUT_ESTIMATE_TOKENS = 1200;

export function estimateSingleRunTokens(promptChars: number): number {
  const inputEstimate = Math.max(100, Math.ceil(Math.max(0, promptChars) / 4));
  return inputEstimate + BASE_OUTPUT_ESTIMATE_TOKENS;
}

export type CompareBudgetDecision =
  | {
      allowed: true;
      estimatedDoubleTokens: number;
      estimatedPercent: number;
      remainingTokens: number;
      singleRunTokens: number;
    }
  | {
      allowed: false;
      canRunSingle: boolean;
      estimatedDoubleTokens: number;
      message: string;
      reason:
        | "model_not_allowed"
        | "quota_exhausted"
        | "quota_only_single"
        | "same_model";
      remainingTokens: number;
      singleRunTokens: number;
    };

export function evaluateCompareBudget(params: {
  primaryModelAllowed: boolean;
  primaryModelId: string;
  promptChars: number;
  secondaryModelAllowed: boolean;
  secondaryModelId: string;
  tier?: string | null;
  tokensUsed: number;
}): CompareBudgetDecision {
  const limit = getTierChatWeeklyLimit(params.tier);
  const remainingTokens = Math.max(0, limit - Math.max(0, params.tokensUsed));
  const singleRunTokens = estimateSingleRunTokens(params.promptChars);
  const estimatedDoubleTokens = singleRunTokens * 2;

  if (
    params.primaryModelId.trim().toLowerCase() ===
    params.secondaryModelId.trim().toLowerCase()
  ) {
    return {
      allowed: false,
      canRunSingle: remainingTokens >= singleRunTokens,
      estimatedDoubleTokens,
      message:
        "Sélectionnez deux modèles différents pour comparer leurs réponses.",
      reason: "same_model",
      remainingTokens,
      singleRunTokens,
    };
  }

  if (!params.primaryModelAllowed || !params.secondaryModelAllowed) {
    return {
      allowed: false,
      canRunSingle:
        params.primaryModelAllowed && remainingTokens >= singleRunTokens,
      estimatedDoubleTokens,
      message:
        "Un des deux modèles choisis n'est pas accessible avec votre forfait.",
      reason: "model_not_allowed",
      remainingTokens,
      singleRunTokens,
    };
  }

  if (remainingTokens < singleRunTokens) {
    return {
      allowed: false,
      canRunSingle: false,
      estimatedDoubleTokens,
      message:
        "Votre quota hebdomadaire est insuffisant pour lancer une génération.",
      reason: "quota_exhausted",
      remainingTokens,
      singleRunTokens,
    };
  }

  if (remainingTokens < estimatedDoubleTokens) {
    return {
      allowed: false,
      canRunSingle: true,
      estimatedDoubleTokens,
      message:
        "Votre quota restant ne suffit pas pour deux modèles simultanés, mais permet une génération simple.",
      reason: "quota_only_single",
      remainingTokens,
      singleRunTokens,
    };
  }

  const estimatedPercent =
    limit > 0 ? Number(((estimatedDoubleTokens / limit) * 100).toFixed(2)) : 0;

  return {
    allowed: true,
    estimatedDoubleTokens,
    estimatedPercent,
    remainingTokens,
    singleRunTokens,
  };
}
