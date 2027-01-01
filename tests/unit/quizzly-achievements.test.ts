import { describe, expect, it } from "vitest";
import {
  CATALOGUE_SUCCES,
  type ContexteSucces,
  etatsSucces,
  evaluerSucces,
  progressionSucces,
  succesParId,
  succesPourCarte,
} from "@/lib/quizzly/achievements";

const base: ContexteSucces = {
  bonnesReponses: 0,
  ligue: "bronze",
  matieresSuivies: 0,
  niveau: 1,
  quizParfaits: 0,
  quizReussis: 0,
  serieRecord: 0,
  totalReponses: 0,
  xp: 0,
};

describe("succès Quizzly", () => {
  it("expose trente et un succès aux identifiants uniques et aux cibles positives", () => {
    expect(CATALOGUE_SUCCES).toHaveLength(31);
    expect(new Set(CATALOGUE_SUCCES.map((s) => s.id)).size).toBe(31);
    for (const succes of CATALOGUE_SUCCES) {
      expect(succes.cible).toBeGreaterThan(0);
      expect(succes.titre.length).toBeGreaterThan(0);
      expect(succes.description.length).toBeGreaterThan(0);
    }
  });

  it("débloque le premier pas et les paliers de volume sans dépasser la cible", () => {
    expect(evaluerSucces({ ...base, quizReussis: 1 })).toContain("premier-pas");
    expect(evaluerSucces({ ...base, quizReussis: 5 })).toEqual(
      expect.arrayContaining(["premier-pas", "cinq-quiz"])
    );
    expect(evaluerSucces({ ...base, quizReussis: 50 })).toEqual(
      expect.arrayContaining([
        "premier-pas",
        "cinq-quiz",
        "dix-quiz",
        "vingt-cinq-quiz",
        "cinquante-quiz",
      ])
    );
    const definition = succesParId("cinq-quiz");
    expect(definition).not.toBeNull();
    expect(progressionSucces(definition!, { ...base, quizReussis: 42 })).toBe(
      5
    );
  });

  it("exige vingt réponses avant de juger la précision", () => {
    const presque = { ...base, bonnesReponses: 10, totalReponses: 10 };
    expect(evaluerSucces(presque)).not.toContain("precision-quatre-vingt-dix");
    expect(
      progressionSucces(succesParId("precision-quatre-vingt-dix")!, presque)
    ).toBe(0);

    const assez = { ...base, bonnesReponses: 19, totalReponses: 20 };
    expect(evaluerSucces(assez)).toContain("precision-quatre-vingt-dix");
    expect(
      progressionSucces(succesParId("precision-quatre-vingt-dix")!, assez)
    ).toBe(90);
  });

  it("traduit la ligue en rang et respecte les paliers de niveau et de série", () => {
    expect(evaluerSucces({ ...base, ligue: "silver" })).toContain(
      "ligue-argent"
    );
    expect(evaluerSucces({ ...base, ligue: "bronze" })).not.toContain(
      "ligue-argent"
    );
    expect(evaluerSucces({ ...base, niveau: 10 })).toEqual(
      expect.arrayContaining(["niveau-cinq", "niveau-dix"])
    );
    expect(evaluerSucces({ ...base, serieRecord: 7 })).toEqual(
      expect.arrayContaining(["serie-trois", "serie-sept"])
    );
    expect(evaluerSucces({ ...base, matieresSuivies: 3 })).toContain(
      "trois-matieres"
    );
  });

  it("rend tous les succès avec leur progression et leur date de déblocage", () => {
    const date = new Date("2026-12-01T10:30:00.000Z");
    const etats = etatsSucces(
      { ...base, quizReussis: 5 },
      new Map([["premier-pas", date]])
    );
    expect(etats).toHaveLength(31);
    const premier = etats.find((s) => s.id === "premier-pas");
    expect(premier?.debloque).toBe(true);
    expect(premier?.debloqueLe).toBe(date.toISOString());
    expect(premier?.progression).toBe(premier?.cible);
    const cinq = etats.find((s) => s.id === "cinq-quiz");
    expect(cinq?.debloque).toBe(false);
    expect(cinq?.progression).toBe(5);
  });

  it("met les succès débloqués en tête de la carte, puis complète à trois", () => {
    const etats = etatsSucces(
      { ...base, quizReussis: 1 },
      new Map([["premier-pas", new Date()]])
    );
    const carte = succesPourCarte(etats);
    expect(carte).toHaveLength(3);
    expect(carte[0]?.id).toBe("premier-pas");
    expect(carte[0]?.debloque).toBe(true);
  });
});
