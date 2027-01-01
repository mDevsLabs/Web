/**
 * Calcul pur de la maîtrise par compétence/chapitre/matière et parcours adaptatif (Quizzly 2.0).
 */

export type MasteryChapterInput = {
  chapterOrder: number;
  chapterTitle: string;
  quizIds: string[];
  subjectId: string;
  subjectLabel: string;
};

export type AttemptSummaryForMastery = {
  correctCount: number;
  quizId: string;
  totalCount: number;
};

export type ChapterMastery = {
  attemptedCount: number;
  chapterOrder: number;
  chapterTitle: string;
  masteryPercent: number;
  nextQuizId: string | null;
  passedCount: number;
  subjectId: string;
  subjectLabel: string;
  totalQuizzes: number;
};

export type AdaptiveRecommendation = {
  masteryPercent: number;
  quizId: string;
  reason: string;
  subjectId: string;
  subjectLabel: string;
  title: string;
};

export function calculerMaitriseChapitres(params: {
  attempts: readonly AttemptSummaryForMastery[];
  chapters: readonly MasteryChapterInput[];
  passedIds: ReadonlySet<string>;
}): ChapterMastery[] {
  const bestByQuiz = new Map<string, number>();
  for (const att of params.attempts) {
    if (att.totalCount <= 0) continue;
    const ratio = Math.min(1, Math.max(0, att.correctCount / att.totalCount));
    const prev = bestByQuiz.get(att.quizId) ?? 0;
    if (ratio > prev) {
      bestByQuiz.set(att.quizId, ratio);
    }
  }

  return params.chapters.map((chap) => {
    let sum = 0;
    let attemptedCount = 0;
    let passedCount = 0;
    let nextQuizId: string | null = null;

    for (const qId of chap.quizIds) {
      const isPassed = params.passedIds.has(qId);
      if (isPassed) {
        passedCount += 1;
      } else if (!nextQuizId) {
        nextQuizId = qId;
      }
      const ratio = bestByQuiz.get(qId);
      if (ratio !== undefined) {
        attemptedCount += 1;
        sum += ratio;
      } else if (isPassed) {
        sum += 0.85;
      }
    }

    const masteryPercent =
      chap.quizIds.length > 0
        ? Math.round((sum / chap.quizIds.length) * 100)
        : 0;

    return {
      attemptedCount,
      chapterOrder: chap.chapterOrder,
      chapterTitle: chap.chapterTitle,
      masteryPercent,
      nextQuizId,
      passedCount,
      subjectId: chap.subjectId,
      subjectLabel: chap.subjectLabel,
      totalQuizzes: chap.quizIds.length,
    };
  });
}

export function recommanderProchaineLecon(params: {
  attempts: readonly AttemptSummaryForMastery[];
  chapitres: readonly ChapterMastery[];
  quizTitles: ReadonlyMap<string, string>;
}): AdaptiveRecommendation | null {
  // 1. Priorité aux quiz commencés avec un score fragile (< 75 %)
  const faible = params.attempts.find(
    (a) => a.totalCount > 0 && a.correctCount / a.totalCount < 0.75
  );
  if (faible) {
    const chap = params.chapitres.find(
      (c) => c.nextQuizId === faible.quizId || c.masteryPercent < 75
    );
    const title = params.quizTitles.get(faible.quizId);
    if (title && chap) {
      return {
        masteryPercent: Math.round(
          (faible.correctCount / Math.max(1, faible.totalCount)) * 100
        ),
        quizId: faible.quizId,
        reason: "À consolider suite à une tentative récente sous 75 %",
        subjectId: chap.subjectId,
        subjectLabel: chap.subjectLabel,
        title,
      };
    }
  }

  // 2. Sinon chapitre en cours le moins maîtrisé ayant un quiz restant
  const candidats = params.chapitres
    .filter((c) => c.nextQuizId !== null)
    .sort((a, b) => {
      if (a.attemptedCount > 0 && b.attemptedCount === 0) return -1;
      if (a.attemptedCount === 0 && b.attemptedCount > 0) return 1;
      return a.masteryPercent - b.masteryPercent;
    });

  const cible = candidats[0];
  if (!cible?.nextQuizId) {
    return null;
  }
  return {
    masteryPercent: cible.masteryPercent,
    quizId: cible.nextQuizId,
    reason:
      cible.attemptedCount > 0
        ? `Chapitre entamé (${cible.masteryPercent} % de maîtrise)`
        : "Prochaine étape recommandée selon votre progression",
    subjectId: cible.subjectId,
    subjectLabel: cible.subjectLabel,
    title: params.quizTitles.get(cible.nextQuizId) ?? cible.chapterTitle,
  };
}
