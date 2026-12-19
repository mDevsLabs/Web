import "server-only";

import { and, eq } from "drizzle-orm";
import { dbReady, getDb } from "@/lib/db/queries/connection";
import {
  type QuizzlyErrorCardMetadata,
  quizzlyCardReview,
  quizzlyProfile,
  quizzlyUserSynthese,
} from "@/lib/db/schema";
import type { SuccesDebloque } from "@/lib/quizzly/achievements";
import { assurerSiege } from "@/lib/quizzly/league-store";
import {
  notifierSerieQuizzly,
  planifierRappelQuotidienQuizzly,
} from "@/lib/quizzly/notifications";
import { normaliserPreferencesQuizzly } from "@/lib/quizzly/preferences";
import { estAnneeScolaire } from "@/lib/quizzly/program";
import {
  ajouterXpSemaineDansTx,
  assurerProfil,
  attribuerSucces,
} from "@/lib/quizzly/queries/profile-and-stats";
import {
  boosterActif,
  jourParis,
  recordSerie,
  semaineIso,
  serieApresTentative,
  xpAvecBooster,
} from "@/lib/quizzly/rules";
import {
  buildDailySrsQueue,
  buildFlashcardsFromSyntheses,
  SRS_DAILY_GEM_REWARD,
  SRS_DAILY_GEM_THRESHOLD,
  SRS_XP_GOOD,
  SRS_XP_LOW,
  type SrsFlashcard,
  type SrsGrade,
  scheduleSrsReview,
  xpPourRevisionSrs,
} from "@/lib/quizzly/srs";
import { FICHES_SYNTHESE } from "@/lib/quizzly/synthese-data";

/**
 * Requêtes serveur pour les flashcards FSRS Quizzly 2.0 (fiches unifiées,
 * cours importés et cartes créées automatiquement depuis les erreurs réelles).
 */

export async function enregistrerCartesErreursQuiz(params: {
  mistakes: Array<{
    answer: string;
    explanation?: string;
    question: string;
    questionId: string;
  }>;
  now?: Date;
  quizId: string;
  subjectId?: string;
  subjectLabel: string;
  title: string;
  userId: string;
}): Promise<void> {
  if (params.mistakes.length === 0) {
    return;
  }
  await dbReady();
  const db = getDb();
  const now = params.now ?? new Date();

  for (const m of params.mistakes.slice(0, 10)) {
    const cardId = `mistake:${params.quizId}:${m.questionId}`.slice(0, 160);
    const meta: QuizzlyErrorCardMetadata = {
      answer: m.answer.slice(0, 320),
      explanation: m.explanation?.slice(0, 320),
      hint: m.explanation?.slice(0, 200),
      question: m.question.slice(0, 260),
      quizId: params.quizId,
      subjectId: params.subjectId,
      subjectLabel: params.subjectLabel,
      title: params.title.slice(0, 140),
    };
    await db
      .insert(quizzlyCardReview)
      .values({
        cardId,
        cardMetadata: meta,
        difficulty: 6.5,
        dueAt: now,
        ease: 2.3,
        intervalDays: 0,
        lapses: 1,
        lastGrade: 0,
        repetitions: 0,
        stability: 0.5,
        updatedAt: now,
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          cardMetadata: meta,
          dueAt: now,
          lapses: 1,
          lastGrade: 0,
          repetitions: 0,
          stability: 0.5,
          updatedAt: now,
        },
        target: [quizzlyCardReview.userId, quizzlyCardReview.cardId],
      });
  }
}

export async function getUserSrsQueue(
  userId: string,
  options?: {
    now?: Date;
    sourceFilter?: "all" | "curriculum" | "mistake" | "user_import";
    subjectFilter?: string;
  }
) {
  const now = options?.now ?? new Date();
  const profil = await assurerProfil(userId);
  const db = getDb();
  const [userSyntheses, reviews] = await Promise.all([
    db
      .select()
      .from(quizzlyUserSynthese)
      .where(eq(quizzlyUserSynthese.userId, userId))
      .limit(50),
    db
      .select()
      .from(quizzlyCardReview)
      .where(eq(quizzlyCardReview.userId, userId))
      .limit(600),
  ]);

  const schoolYear = estAnneeScolaire(profil.schoolYear)
    ? profil.schoolYear
    : "6e";
  const subjects = Array.isArray(profil.subjects)
    ? (profil.subjects as string[])
    : [];

  const synthCards = buildFlashcardsFromSyntheses({
    curriculumFiches: FICHES_SYNTHESE,
    schoolYear,
    subjects,
    userSyntheses,
  });

  const mistakeCards: SrsFlashcard[] = [];
  for (const rev of reviews) {
    if (rev.cardId.startsWith("mistake:") && rev.cardMetadata) {
      mistakeCards.push({
        answer: rev.cardMetadata.answer,
        cardId: rev.cardId,
        hint: rev.cardMetadata.hint ?? rev.cardMetadata.explanation,
        question: `[Erreur] ${rev.cardMetadata.question}`,
        quizId: rev.cardMetadata.quizId,
        source: "mistake",
        subjectId: rev.cardMetadata.subjectId,
        subjectLabel: rev.cardMetadata.subjectLabel,
        title: rev.cardMetadata.title,
      });
    }
  }

  let allCards = [...mistakeCards, ...synthCards];
  if (options?.sourceFilter && options.sourceFilter !== "all") {
    allCards = allCards.filter((c) => c.source === options.sourceFilter);
  }
  if (options?.subjectFilter && options.subjectFilter !== "toutes") {
    allCards = allCards.filter((c) => c.subjectId === options.subjectFilter);
  }

  const { dueCards, newCards, queue } = buildDailySrsQueue({
    allCards,
    now,
    reviews,
  });

  return {
    dueCount: dueCards.length,
    mistakeCount: mistakeCards.length,
    newCount: newCards.length,
    queue,
    reviewedTotal: reviews.length,
  };
}

export async function recordUserSrsReview(params: {
  cardId: string;
  grade: SrsGrade;
  now?: Date;
  userId: string;
}) {
  const now = params.now ?? new Date();
  const aujourdhui = jourParis(now);
  const semaine = semaineIso(aujourdhui);
  await dbReady();
  const db = getDb();

  const [userSyntheses, existingRow] = await Promise.all([
    db
      .select()
      .from(quizzlyUserSynthese)
      .where(eq(quizzlyUserSynthese.userId, params.userId))
      .limit(50),
    db
      .select()
      .from(quizzlyCardReview)
      .where(
        and(
          eq(quizzlyCardReview.userId, params.userId),
          eq(quizzlyCardReview.cardId, params.cardId)
        )
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  const allowedCards = buildFlashcardsFromSyntheses({
    curriculumFiches: FICHES_SYNTHESE,
    userSyntheses,
  });
  const isKnownCard =
    allowedCards.some((card) => card.cardId === params.cardId) ||
    (params.cardId.startsWith("mistake:") && existingRow !== null);

  if (!isKnownCard) {
    return null;
  }

  await assurerProfil(params.userId);
  await assurerSiege(params.userId);

  const txResult = await db.transaction(async (tx) => {
    const [profil] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, params.userId))
      .for("update")
      .limit(1);
    if (!profil) {
      throw new Error("Profil Quizzly introuvable.");
    }

    const reviews = await tx
      .select()
      .from(quizzlyCardReview)
      .where(eq(quizzlyCardReview.userId, params.userId))
      .limit(600);

    const existing = reviews.find((r) => r.cardId === params.cardId) ?? null;
    const alreadyReviewedToday =
      existing !== null &&
      jourParis(existing.updatedAt) === aujourdhui &&
      existing.repetitions > 0;

    let xpDejaGagneAujourdHui = 0;
    let reviewsTodayCount = 0;
    for (const r of reviews) {
      if (jourParis(r.updatedAt) === aujourdhui && r.repetitions > 0) {
        reviewsTodayCount += 1;
        xpDejaGagneAujourdHui += r.lastGrade >= 2 ? SRS_XP_GOOD : SRS_XP_LOW;
      }
    }

    const xpBrut = alreadyReviewedToday
      ? 0
      : xpPourRevisionSrs({
          grade: params.grade,
          xpDejaGagneAujourdHui,
        });
    const xpAwarded = xpAvecBooster(
      xpBrut,
      boosterActif(profil.xpBoostUntil, now)
    );
    const gemsAwarded =
      !alreadyReviewedToday && reviewsTodayCount + 1 === SRS_DAILY_GEM_THRESHOLD
        ? SRS_DAILY_GEM_REWARD
        : 0;

    const next = scheduleSrsReview({
      grade: params.grade,
      now,
      previous: existing,
    });

    const [saved] = await tx
      .insert(quizzlyCardReview)
      .values({
        cardId: params.cardId,
        difficulty: next.difficulty,
        dueAt: next.dueAt,
        ease: next.ease,
        intervalDays: next.intervalDays,
        lapses: next.lapses,
        lastGrade: next.lastGrade,
        repetitions: next.repetitions,
        stability: next.stability,
        updatedAt: now,
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          difficulty: next.difficulty,
          dueAt: next.dueAt,
          ease: next.ease,
          intervalDays: next.intervalDays,
          lapses: next.lapses,
          lastGrade: next.lastGrade,
          repetitions: next.repetitions,
          stability: next.stability,
          updatedAt: now,
        },
        target: [quizzlyCardReview.userId, quizzlyCardReview.cardId],
      })
      .returning();

    const serie = serieApresTentative(
      {
        streakCount: profil.streakCount,
        streakFreezes: profil.streakFreezes,
        streakLastDay: profil.streakLastDay,
      },
      aujourdhui
    );

    await tx
      .update(quizzlyProfile)
      .set({
        gems: profil.gems + gemsAwarded,
        streakBest: recordSerie(serie.streakCount, profil.streakBest),
        streakCount: serie.streakCount,
        streakFreezes: serie.streakFreezes,
        streakLastDay: serie.streakLastDay,
        updatedAt: now,
        xp: profil.xp + xpAwarded,
      })
      .where(eq(quizzlyProfile.userId, params.userId));

    await ajouterXpSemaineDansTx(tx, params.userId, semaine, xpAwarded);

    return {
      freezeUsed: serie.streakFreezes < profil.streakFreezes,
      gemsAwarded,
      preferences: normaliserPreferencesQuizzly(profil.preferences),
      previousStreak: profil.streakCount,
      review: saved,
      streakCount: serie.streakCount,
      streakLastDayBefore: profil.streakLastDay,
      xpAwarded,
    };
  });

  let newAchievements: SuccesDebloque[] = [];
  try {
    newAchievements = await attribuerSucces(params.userId);
  } catch (error) {
    console.error("recordUserSrsReview attribuerSucces", error);
  }

  if (txResult.streakCount > txResult.previousStreak || txResult.freezeUsed) {
    await notifierSerieQuizzly({
      freezeUsed: txResult.freezeUsed,
      jour: aujourdhui,
      streakCount: txResult.streakCount,
      userId: params.userId,
    }).catch(() => undefined);
  }
  if (
    txResult.preferences.reminders &&
    txResult.streakLastDayBefore !== aujourdhui
  ) {
    await planifierRappelQuotidienQuizzly({
      maintenant: now,
      playedToday: true,
      remindersEnabled: true,
      userId: params.userId,
    }).catch(() => undefined);
  }

  return {
    gemsAwarded: txResult.gemsAwarded,
    newAchievements,
    review: txResult.review,
    streakCount: txResult.streakCount,
    xpAwarded: txResult.xpAwarded,
  };
}
