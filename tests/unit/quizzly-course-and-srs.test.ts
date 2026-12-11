import { describe, expect, it } from "vitest";
import {
  MAX_COURSE_UPLOAD_BYTES,
  validateCourseText,
  validateCourseUploadBounds,
} from "@/lib/quizzly/import-course-pure";
import {
  buildDailySrsQueue,
  buildFlashcardsFromSyntheses,
  SRS_DAILY_NEW_CARDS_CAP,
  scheduleSrsReview,
} from "@/lib/quizzly/srs";
import { FICHES_SYNTHESE } from "@/lib/quizzly/synthese-data";

describe("Lot F1 — Quizzly import de cours (bornes anti-bombe)", () => {
  it("refuse les fichiers surdimensionnés, vides ou au format interdit avant toute génération", () => {
    expect(
      validateCourseUploadBounds({
        bytesLength: MAX_COURSE_UPLOAD_BYTES + 1,
        filename: "gros.pdf",
        mimeType: "application/pdf",
      }).ok
    ).toBe(false);

    expect(
      validateCourseUploadBounds({
        bytesLength: 1024,
        filename: "script.exe",
        mimeType: "application/octet-stream",
      }).ok
    ).toBe(false);

    expect(
      validateCourseUploadBounds({
        bytesLength: 4096,
        filename: "chapitre1.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      })
    ).toEqual({ kind: "docx", ok: true });

    expect(validateCourseText("Trop court").ok).toBe(false);
    expect(validateCourseText("Cours complet ".repeat(20)).ok).toBe(true);
  });
});

describe("Lot F2 — Quizzly flashcards SRS (horloge injectée, zéro DB)", () => {
  it("calcule des intervalles croissants selon la note (0..3) et borne l'aisance", () => {
    const day0 = new Date("2026-09-01T08:00:00.000Z");

    const r1 = scheduleSrsReview({ grade: 2, now: day0 });
    expect(r1.repetitions).toBe(1);
    expect(r1.intervalDays).toBe(1);

    const day1 = r1.dueAt;
    const r2 = scheduleSrsReview({ grade: 2, now: day1, previous: r1 });
    expect(r2.repetitions).toBe(2);
    expect(r2.intervalDays).toBe(6);

    const day7 = r2.dueAt;
    const r3 = scheduleSrsReview({ grade: 3, now: day7, previous: r2 });
    expect(r3.intervalDays).toBeGreaterThan(r2.intervalDays);
    expect(r3.ease).toBeGreaterThan(r2.ease);

    // Oubli (grade 0) remet repetitions à 0 et intervalle à 1 jour
    const reset = scheduleSrsReview({ grade: 0, now: day7, previous: r3 });
    expect(reset.repetitions).toBe(0);
    expect(reset.intervalDays).toBe(1);
  });

  it("amorce la file quotidienne avec un plafond borné (aucune création massive à l'inscription)", () => {
    const allCards = buildFlashcardsFromSyntheses({
      curriculumFiches: FICHES_SYNTHESE,
      userSyntheses: [
        {
          commonMistakes: ["Confondre vitesse et accélération"],
          formulaOrRule: "v = d / t",
          id: "u1",
          keyPoints: ["Unité m/s", "Mouvement uniforme"],
          mnemonic: null,
          summary: "La vitesse moyenne relie distance et durée.",
          title: "Cinématique",
        },
      ],
    });
    expect(allCards.length).toBeGreaterThan(SRS_DAILY_NEW_CARDS_CAP);

    const now = new Date("2026-09-01T10:00:00.000Z");
    const day1 = buildDailySrsQueue({ allCards, now, reviews: [] });
    expect(day1.dueCards).toHaveLength(0);
    expect(day1.newCards).toHaveLength(SRS_DAILY_NEW_CARDS_CAP);
    expect(day1.queue).toHaveLength(SRS_DAILY_NEW_CARDS_CAP);

    // Une carte due arrive avant les nouvelles cartes
    const dueReview = {
      cardId: allCards[0].cardId,
      dueAt: new Date("2026-09-01T09:00:00.000Z"),
      repetitions: 1,
    };
    const day2 = buildDailySrsQueue({ allCards, now, reviews: [dueReview] });
    expect(day2.dueCards).toHaveLength(1);
    expect(day2.queue[0]?.cardId).toBe(allCards[0].cardId);
  });
});
