import { describe, expect, it } from "vitest";
import { normaliserNomAffiche } from "@/lib/quizzly/name";
import {
  recompensesPremiereValidationNormalisee,
  scoreNormaliseSur10,
} from "@/lib/quizzly/rules";

describe("Lot 1 P0 — Échelle normalisée des quiz importés et identité", () => {
  it("normalise les récompenses sur 10 quel que soit le nombre de questions (5..10)", () => {
    // 4/5 = 8/10 -> validé : 8 XP + 5 gemmes
    expect(scoreNormaliseSur10(4, 5)).toBe(8);
    expect(recompensesPremiereValidationNormalisee(4, 5)).toEqual({
      gems: 5,
      scaledScore: 8,
      xp: 8,
    });

    // 7/8 = 8.75 -> arrondi à 9/10 -> validé : 9 XP + 5 gemmes
    expect(recompensesPremiereValidationNormalisee(7, 8)).toEqual({
      gems: 5,
      scaledScore: 9,
      xp: 9,
    });

    // 5/5 = 10/10 -> 10 XP + 5 gemmes
    expect(recompensesPremiereValidationNormalisee(5, 5)).toEqual({
      gems: 5,
      scaledScore: 10,
      xp: 10,
    });

    // 3/5 = 6/10 -> refusé : 0 XP, 0 gemme
    expect(recompensesPremiereValidationNormalisee(3, 5)).toEqual({
      gems: 0,
      scaledScore: 6,
      xp: 0,
    });
  });

  it("valide le nom affiché indépendamment du username de connexion", () => {
    expect(normaliserNomAffiche("42")).toBe("42");
    expect(normaliserNomAffiche("  Alice  Martin ")).toBe("Alice Martin");
  });
});
