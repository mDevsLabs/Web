import { describe, expect, it } from "vitest";
import {
  NOMBRE_QUETES_PAR_CATALOGUE,
  QUETES_HEBDOMADAIRES,
  QUETES_QUOTIDIENNES,
} from "@/lib/quizzly/quetes";
import {
  GEMMES_QUETE_HEBDOMADAIRE,
  MESURES_HEBDOMADAIRES,
  MESURES_QUOTIDIENNES,
  tirerUneParMesure,
  XP_QUETE_QUOTIDIENNE,
} from "@/lib/quizzly/rules";

describe("catalogues de quêtes Quizzly", () => {
  it("publie 600 quêtes quotidiennes à 10 XP", () => {
    expect(NOMBRE_QUETES_PAR_CATALOGUE).toBe(600);
    expect(QUETES_QUOTIDIENNES).toHaveLength(600);
    const ids = new Set(QUETES_QUOTIDIENNES.map((quete) => quete.id));
    const titres = new Set(QUETES_QUOTIDIENNES.map((quete) => quete.titre));
    const descriptions = new Set(
      QUETES_QUOTIDIENNES.map((quete) => quete.description)
    );
    expect(ids.size).toBe(600);
    expect(titres.size).toBe(600);
    expect(descriptions.size).toBe(600);
    for (const quete of QUETES_QUOTIDIENNES) {
      expect(quete.monnaie).toBe("xp");
      expect(quete.recompense).toBe(XP_QUETE_QUOTIDIENNE);
      expect(MESURES_QUOTIDIENNES).toContain(quete.mesure);
    }
    expect(new Set(QUETES_QUOTIDIENNES.map((quete) => quete.mesure)).size).toBe(
      MESURES_QUOTIDIENNES.length
    );
  });

  it("publie 600 quêtes hebdomadaires en gemmes", () => {
    expect(QUETES_HEBDOMADAIRES).toHaveLength(600);
    const ids = new Set(QUETES_HEBDOMADAIRES.map((quete) => quete.id));
    const titres = new Set(QUETES_HEBDOMADAIRES.map((quete) => quete.titre));
    const descriptions = new Set(
      QUETES_HEBDOMADAIRES.map((quete) => quete.description)
    );
    expect(ids.size).toBe(600);
    expect(titres.size).toBe(600);
    expect(descriptions.size).toBe(600);
    for (const quete of QUETES_HEBDOMADAIRES) {
      expect(quete.monnaie).toBe("gemmes");
      expect(GEMMES_QUETE_HEBDOMADAIRE).toContain(quete.recompense);
      expect(MESURES_HEBDOMADAIRES).toContain(quete.mesure);
    }
    expect(
      new Set(QUETES_HEBDOMADAIRES.map((quete) => quete.mesure)).size
    ).toBe(MESURES_HEBDOMADAIRES.length);
  });

  it("fige un tirage global, une mesure par quête", () => {
    const jour = tirerUneParMesure(
      QUETES_QUOTIDIENNES,
      "daily:2026-10-31",
      MESURES_QUOTIDIENNES
    );
    expect(jour).toHaveLength(3);
    expect(new Set(jour.map((quete) => quete.mesure)).size).toBe(3);
    expect(
      tirerUneParMesure(
        QUETES_QUOTIDIENNES,
        "daily:2026-10-31",
        MESURES_QUOTIDIENNES
      ).map((quete) => quete.id)
    ).toEqual(jour.map((quete) => quete.id));

    const semaine = tirerUneParMesure(
      QUETES_HEBDOMADAIRES,
      "weekly:2026-W44",
      MESURES_HEBDOMADAIRES
    );
    expect(semaine).toHaveLength(5);
    expect(new Set(semaine.map((quete) => quete.mesure)).size).toBe(5);

    const jours = Array.from({ length: 14 }, (_, index) => {
      const quantieme = String(index + 1).padStart(2, "0");
      return tirerUneParMesure(
        QUETES_QUOTIDIENNES,
        `daily:2026-10-${quantieme}`,
        MESURES_QUOTIDIENNES
      )[0]?.id;
    });
    expect(new Set(jours).size).toBeGreaterThan(1);
  });

  it("préserve les 100 premières quêtes historiques et équilibre les nouvelles", () => {
    expect(QUETES_QUOTIDIENNES[0]?.id).toBe("qd-001");
    expect(QUETES_QUOTIDIENNES[34]?.id).toBe("qd-035");
    expect(QUETES_QUOTIDIENNES[34]?.mesure).toBe("sans_faute");
    expect(QUETES_QUOTIDIENNES[99]?.id).toBe("qd-100");
    expect(QUETES_QUOTIDIENNES[100]?.id).toBe("qd-101");
    expect(QUETES_QUOTIDIENNES[599]?.id).toBe("qd-600");

    expect(QUETES_HEBDOMADAIRES[0]?.id).toBe("qh-001");
    expect(QUETES_HEBDOMADAIRES[69]?.id).toBe("qh-070");
    expect(QUETES_HEBDOMADAIRES[69]?.mesure).toBe("serie");
    expect(QUETES_HEBDOMADAIRES[99]?.id).toBe("qh-100");
    expect(QUETES_HEBDOMADAIRES[100]?.id).toBe("qh-101");
    expect(QUETES_HEBDOMADAIRES[599]?.id).toBe("qh-600");
  });
});
