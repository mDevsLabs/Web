import { describe, expect, it } from "vitest";
import {
  estimateSingleRunTokens,
  evaluateCompareBudget,
} from "@/lib/chat/compare";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";

describe("Lot I — Comparaison de deux modèles côte-à-côte (double décompte & prévol)", () => {
  it("autorise lorsque les deux modèles sont accessibles et le quota couvre 2× le coût estimé", () => {
    const decision = evaluateCompareBudget({
      primaryModelAllowed: true,
      primaryModelId: "mai-2.5-omni",
      promptChars: 400,
      secondaryModelAllowed: true,
      secondaryModelId: "mai-2.5-apex",
      tier: "pro",
      tokensUsed: 100_000,
    });
    expect(decision.allowed).toBe(true);
    if (decision.allowed) {
      expect(decision.estimatedDoubleTokens).toBe(
        estimateSingleRunTokens(400) * 2
      );
    }
  });

  it("refuse avant tout appel si le quota ne suffit que pour un seul modèle et propose le run simple", () => {
    const freeLimit = getTierChatWeeklyLimit("free");
    const single = estimateSingleRunTokens(400);
    const decision = evaluateCompareBudget({
      primaryModelAllowed: true,
      primaryModelId: "mai-2.5-omni",
      promptChars: 400,
      secondaryModelAllowed: true,
      secondaryModelId: "other-free",
      tier: "free",
      tokensUsed: freeLimit - Math.floor(single * 1.5),
    });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.reason).toBe("quota_only_single");
      expect(decision.canRunSingle).toBe(true);
    }
  });

  it("refuse totalement si quota épuisé ou si un modèle est interdit au forfait", () => {
    const freeLimit = getTierChatWeeklyLimit("free");
    const exhausted = evaluateCompareBudget({
      primaryModelAllowed: true,
      primaryModelId: "a",
      promptChars: 400,
      secondaryModelAllowed: true,
      secondaryModelId: "b",
      tier: "free",
      tokensUsed: freeLimit,
    });
    expect(exhausted.allowed).toBe(false);
    if (!exhausted.allowed) {
      expect(exhausted.canRunSingle).toBe(false);
      expect(exhausted.reason).toBe("quota_exhausted");
    }

    const forbidden = evaluateCompareBudget({
      primaryModelAllowed: true,
      primaryModelId: "mai-2.5-omni",
      promptChars: 200,
      secondaryModelAllowed: false,
      secondaryModelId: "mai-2.5-opal",
      tier: "free",
      tokensUsed: 0,
    });
    expect(forbidden.allowed).toBe(false);
    if (!forbidden.allowed) {
      expect(forbidden.reason).toBe("model_not_allowed");
    }
  });
});
