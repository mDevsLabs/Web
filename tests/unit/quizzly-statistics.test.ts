import { describe, expect, it } from "vitest";
import {
  calculerStatistiques,
  contexteDepuisStatistiques,
  decalerJour,
  type LigneProgression,
  libelleSemaine,
  maxActivite,
  tauxPrecision,
} from "@/lib/quizzly/statistics";

function ligne(
  overrides: Partial<LigneProgression> & { quizId: string }
): LigneProgression {
  return {
    completedAt: new Date("2026-12-01T10:00:00.000Z"),
    correctCount: 8,
    jour: "2026-12-01",
    matiereId: "mathematiques",
    matiereLabel: "Mathématiques",
    passed: true,
    titre: "Fractions",
    totalCount: 10,
    ...overrides,
  };
}

const entree = {
  aujourdhui: "2026-12-07",
  ligue: "silver" as const,
  niveau: 4,
  serieRecord: 7,
  sujets: ["mathematiques", "francais"],
  xp: 420,
};

describe("statistiques Quizzly", () => {
  it("calcule des taux bornés et arrondis", () => {
    expect(tauxPrecision(0, 0)).toBe(0);
    expect(tauxPrecision(8, 10)).toBe(80);
    expect(tauxPrecision(1, 3)).toBe(33);
    expect(tauxPrecision(99, 10)).toBe(100);
    expect(tauxPrecision(-4, 10)).toBe(0);
  });

  it("agrège la dernière tentative de chaque quiz, les matières et les records", () => {
    const lignes = [
      ligne({ quizId: "q1" }),
      ligne({
        correctCount: 10,
        jour: "2026-12-02",
        quizId: "q2",
        totalCount: 10,
      }),
      ligne({
        correctCount: 4,
        jour: "2026-12-02",
        matiereId: "francais",
        matiereLabel: "Français",
        passed: false,
        quizId: "q3",
        titre: "Grammaire",
      }),
    ];
    const stats = calculerStatistiques({ ...entree, lignes });
    expect(stats.kpis.quizTentes).toBe(3);
    expect(stats.kpis.quizReussis).toBe(2);
    expect(stats.kpis.parfaits).toBe(1);
    expect(stats.kpis.bonnesReponses).toBe(22);
    expect(stats.kpis.totalReponses).toBe(30);
    expect(stats.kpis.precision).toBe(73);
    expect(stats.kpis.matieres).toBe(2);
    expect(stats.matieres[0]).toMatchObject({
      id: "mathematiques",
      quizReussis: 2,
      quizTentes: 2,
    });
    expect(stats.matieres.find((m) => m.id === "francais")?.precision).toBe(40);
    expect(stats.records.meilleurQuiz).toMatchObject({
      score: 10,
      titre: "Fractions",
      total: 10,
    });
    expect(stats.records.meilleurePrecision).toMatchObject({
      precision: 100,
      titre: "Fractions",
    });
    expect(stats.records.meilleureSemaine?.bonnesReponses).toBe(22);
    expect(stats.records.serieRecord).toBe(7);
  });

  it("construit exactement 28 jours d'activité, du plus ancien à aujourd'hui", () => {
    const stats = calculerStatistiques({
      ...entree,
      lignes: [
        ligne({ quizId: "q1", jour: "2026-12-07" }),
        ligne({ correctCount: 2, quizId: "q2", jour: "2026-12-06" }),
        ligne({ correctCount: 1, quizId: "q3", jour: "2026-01-01" }),
      ],
    });
    expect(stats.activite).toHaveLength(28);
    expect(stats.activite[0]?.jour).toBe("2026-11-10");
    expect(stats.activite.at(-1)?.jour).toBe("2026-12-07");
    expect(stats.activite.at(-1)?.quiz).toBe(1);
    expect(stats.activite.at(-1)?.bonnesReponses).toBe(8);
    expect(stats.activite.at(-1)?.label).toBe("07/12");
    expect(maxActivite(stats.activite)).toBe(8);
    expect(stats.activite.some((jour) => jour.jour === "2026-01-01")).toBe(
      false
    );
  });

  it("gère une progression vide sans inventer de record", () => {
    const stats = calculerStatistiques({ ...entree, lignes: [] });
    expect(stats.kpis).toMatchObject({
      bonnesReponses: 0,
      parfaits: 0,
      precision: 0,
      quizReussis: 0,
      quizTentes: 0,
      totalReponses: 0,
    });
    expect(stats.matieres).toEqual([]);
    expect(stats.records.meilleurQuiz).toBeNull();
    expect(stats.records.meilleurePrecision).toBeNull();
    expect(stats.records.meilleureSemaine).toBeNull();
  });

  it("dérive le contexte des succès avec les mêmes totaux", () => {
    const lignes = [
      ligne({ quizId: "q1" }),
      ligne({ correctCount: 2, passed: false, quizId: "q2" }),
    ];
    const contexte = contexteDepuisStatistiques(entree, lignes);
    expect(contexte).toMatchObject({
      bonnesReponses: 10,
      ligue: "silver",
      matieresSuivies: 2,
      niveau: 4,
      quizParfaits: 0,
      quizReussis: 1,
      serieRecord: 7,
      totalReponses: 20,
      xp: 420,
    });
  });

  it("compte les matières pratiquées quand subjects est vide (toutes matières actives)", () => {
    const lignes = [
      ligne({ matiereId: "mathematiques", quizId: "q1" }),
      ligne({ matiereId: "francais", quizId: "q2" }),
      ligne({ matiereId: "svt", quizId: "q3" }),
    ];
    const contexte = contexteDepuisStatistiques(
      { ...entree, sujets: [] },
      lignes
    );
    expect(contexte.matieresSuivies).toBe(3);

    const aucuneLigne = contexteDepuisStatistiques(
      { ...entree, sujets: [] },
      []
    );
    expect(aucuneLigne.matieresSuivies).toBe(0);
  });

  it("décale les jours civils et libelle les semaines ISO", () => {
    expect(decalerJour("2026-01-01", -1)).toBe("2025-12-31");
    expect(decalerJour("2026-03-01", 1)).toBe("2026-03-02");
    expect(libelleSemaine("2026-W49")).toBe("Semaine 49 · 2026");
    expect(libelleSemaine("inconnue")).toBe("inconnue");
  });
});
