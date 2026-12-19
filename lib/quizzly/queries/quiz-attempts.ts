/**
 * Progression Quizzly, par compte.
 *
 * Cœurs, gemmes, série et quêtes sont décidés ici, dans une transaction
 * qui verrouille la ligne du profil. Le client envoie des réponses ;
 * il n'envoie ni score, ni récompense.
 */

import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  type QuizzlyRevealedAnswer,
  quizzlyProfile,
  quizzlyQuizAttempt,
  quizzlyQuizProgress,
} from "@/lib/db/schema";
import type { SuccesDebloque } from "@/lib/quizzly/achievements";
import { construireTentative, scoreRetenu } from "@/lib/quizzly/coach";
import { corrigerQuestion, corrigerQuiz } from "@/lib/quizzly/grade";
import { assurerSiege } from "@/lib/quizzly/league-store";
import {
  analyserIdentifiantQuiz,
  type CurriculumIndex,
  type LoadedQuiz,
  precedentQuiz,
  suivantQuiz,
} from "@/lib/quizzly/load";
import {
  notifierSerieQuizzly,
  planifierRappelQuotidienQuizzly,
} from "@/lib/quizzly/notifications";
import { normaliserPreferencesQuizzly } from "@/lib/quizzly/preferences";
import { estAnneeScolaire } from "@/lib/quizzly/program";
import {
  bonusGemmesProgression,
  boosterActif,
  HEARTS_MAX,
  jourParis,
  mouvementsQuetes,
  recompensesPremiereValidation,
  recordSerie,
  regeneratedHearts,
  semaineIso,
  serieApresTentative,
  xpAvecBooster,
} from "@/lib/quizzly/rules";
import type { QuizQuestion, SubmittedAnswer } from "@/lib/quizzly/schema";
import { enregistrerCartesErreursQuiz } from "@/lib/quizzly/srs-queries";
import { matiereSuivie, normaliserMatieres } from "@/lib/quizzly/subjects";
import {
  ajouterXpSemaineDansTx,
  assurerProfil,
  attribuerSucces,
  type ResultatQuiz,
} from "./profile-and-stats";
import {
  appliquerMouvementsQuetes,
  quetesDuMoment,
} from "./quests-shop-reports";

export type QuizPlayMode = "standard" | "training" | "timed";

function extraireReponseAttendueTexte(q: QuizQuestion): string {
  if (q.type === "fill_blank" || q.type === "short_answer") {
    return (q.acceptedAnswers ?? []).slice(0, 2).join(" / ");
  }
  if (q.type === "matching" && q.pairs) {
    return q.pairs.map((p) => `${p.left} → ${p.right}`).join(" · ");
  }
  if (q.type === "ordering") {
    return q.correctAnswers
      .map((i) => q.options[i])
      .filter(Boolean)
      .join(" → ");
  }
  return q.correctAnswers
    .map((i) => q.options[i])
    .filter(Boolean)
    .join(" / ");
}

export async function ouvrirOuReprendreTentative(params: {
  mode?: QuizPlayMode;
  quiz: LoadedQuiz;
  userId: string;
}): Promise<{
  attemptId: string;
  mode: QuizPlayMode;
  resumeIndex: number;
  revealedAnswers: Record<string, QuizzlyRevealedAnswer>;
  savedAnswers: Array<{
    matchingPairs?: Record<string, string>;
    questionId: string;
    selectedIndexes: number[];
    textAnswer?: string;
  }>;
  startedAt: string;
}> {
  await dbReady();
  const db = getDb();
  const mode: QuizPlayMode = params.mode ?? "standard";
  const [existante] = await db
    .select({
      answers: quizzlyQuizAttempt.answers,
      id: quizzlyQuizAttempt.id,
      revealedAnswers: quizzlyQuizAttempt.revealedAnswers,
      startedAt: quizzlyQuizAttempt.startedAt,
    })
    .from(quizzlyQuizAttempt)
    .where(
      and(
        eq(quizzlyQuizAttempt.userId, params.userId),
        eq(quizzlyQuizAttempt.quizId, params.quiz.id),
        eq(quizzlyQuizAttempt.status, "in_progress"),
        eq(quizzlyQuizAttempt.mode, mode)
      )
    )
    .orderBy(desc(quizzlyQuizAttempt.startedAt))
    .limit(1);

  if (existante) {
    const rev = existante.revealedAnswers ?? {};
    const premierNonRevele = params.quiz.questions.findIndex((q) => !rev[q.id]);
    const resumeIndex =
      premierNonRevele >= 0
        ? premierNonRevele
        : Math.max(0, params.quiz.questions.length - 1);
    const savedAnswers = (existante.answers ?? []).map((a) => {
      const extra =
        a.value && typeof a.value === "object"
          ? (a.value as {
              matchingPairs?: Record<string, string>;
              textAnswer?: string;
            })
          : {};
      return {
        questionId: a.questionId,
        selectedIndexes: a.selectedIndexes ?? [],
        ...(extra.matchingPairs ? { matchingPairs: extra.matchingPairs } : {}),
        ...(extra.textAnswer ? { textAnswer: extra.textAnswer } : {}),
      };
    });
    return {
      attemptId: existante.id,
      mode,
      resumeIndex,
      revealedAnswers: rev,
      savedAnswers,
      startedAt: existante.startedAt.toISOString(),
    };
  }

  const [cree] = await db
    .insert(quizzlyQuizAttempt)
    .values({
      mode,
      quizId: params.quiz.id,
      quizKind: "curriculum",
      status: "in_progress",
      subjectId: params.quiz.subjectId,
      subjectLabel: params.quiz.subjectLabel,
      title: params.quiz.title,
      totalCount: params.quiz.questions.length,
      userId: params.userId,
    })
    .returning({
      id: quizzlyQuizAttempt.id,
      revealedAnswers: quizzlyQuizAttempt.revealedAnswers,
      startedAt: quizzlyQuizAttempt.startedAt,
    });

  if (!cree) {
    throw new Error("Impossible d'ouvrir la tentative Quizzly.");
  }

  return {
    attemptId: cree.id,
    mode,
    resumeIndex: 0,
    revealedAnswers: cree.revealedAnswers ?? {},
    savedAnswers: [],
    startedAt: cree.startedAt.toISOString(),
  };
}

export async function soumettreQuiz(
  userId: string,
  index: CurriculumIndex,
  quiz: LoadedQuiz,
  reponses: SubmittedAnswer[],
  attemptId?: string,
  mode: QuizPlayMode = "standard"
): Promise<
  | { code: "locked" | "no_hearts" | "subject"; ok: false }
  | { ok: true; resultat: ResultatQuiz }
> {
  const note = corrigerQuiz(quiz.questions, reponses);
  const maintenant = new Date();
  const aujourdhui = jourParis(maintenant);
  await assurerProfil(userId);
  await assurerSiege(userId, maintenant);
  const db = getDb();
  const resultat = await db.transaction(async (tx) => {
    const [profil] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, userId))
      .for("update")
      .limit(1);
    if (!profil) {
      throw new Error("Profil Quizzly absent.");
    }
    const tentativeExistante = attemptId
      ? (
          await tx
            .select()
            .from(quizzlyQuizAttempt)
            .where(
              and(
                eq(quizzlyQuizAttempt.id, attemptId),
                eq(quizzlyQuizAttempt.userId, userId),
                eq(quizzlyQuizAttempt.quizId, quiz.id)
              )
            )
            .for("update")
            .limit(1)
        )[0]
      : undefined;

    if (tentativeExistante && tentativeExistante.status === "completed") {
      return {
        ok: true as const,
        resultat: {
          correctCount: tentativeExistante.correctCount,
          gemsAwarded: tentativeExistante.gemsAwarded,
          hearts: profil.hearts,
          nextQuizId: note.passed ? suivantQuiz(index, quiz.id) : null,
          newAchievements: [],
          passed:
            tentativeExistante.totalCount > 0 &&
            tentativeExistante.correctCount >= 8,
          results: note.results,
          streakCount: profil.streakCount,
          streakExtended: false,
          streakFreezeUsed: false,
          totalCount: tentativeExistante.totalCount,
          xpAwarded: tentativeExistante.xpAwarded,
        },
      };
    }

    const precedent = precedentQuiz(index, quiz.id);
    if (precedent) {
      const [dejaPrecedent] = await tx
        .select({ passed: quizzlyQuizProgress.passed })
        .from(quizzlyQuizProgress)
        .where(
          and(
            eq(quizzlyQuizProgress.userId, userId),
            eq(quizzlyQuizProgress.quizId, precedent)
          )
        )
        .limit(1);
      if (!dejaPrecedent?.passed) {
        return { code: "locked", ok: false } as const;
      }
    }
    const regen = regeneratedHearts(
      profil.hearts,
      profil.heartsUpdatedAt,
      maintenant
    );
    const anneeProfil = estAnneeScolaire(profil.schoolYear)
      ? profil.schoolYear
      : "6e";
    const analyseQuiz = analyserIdentifiantQuiz(quiz.id);
    if (
      analyseQuiz &&
      analyseQuiz.year === anneeProfil &&
      !matiereSuivie(
        normaliserMatieres(anneeProfil, profil.subjects),
        analyseQuiz.matiereId
      )
    ) {
      return { code: "subject", ok: false } as const;
    }
    if (mode !== "training" && regen.hearts <= 0) {
      return { code: "no_hearts", ok: false } as const;
    }
    const [existant] = await tx
      .select()
      .from(quizzlyQuizProgress)
      .where(
        and(
          eq(quizzlyQuizProgress.userId, userId),
          eq(quizzlyQuizProgress.quizId, quiz.id)
        )
      )
      .for("update")
      .limit(1);
    const premiere = note.passed && !existant?.passed;
    const brutBase = premiere
      ? recompensesPremiereValidation(note.correctCount)
      : { gems: 0, xp: 0 };
    const elapsedMs = tentativeExistante
      ? Math.max(
          0,
          maintenant.getTime() - tentativeExistante.startedAt.getTime()
        )
      : undefined;
    const bonusChrono =
      mode === "timed" &&
      note.passed &&
      elapsedMs !== undefined &&
      elapsedMs <= 120_000
        ? 2
        : 0;
    const brut =
      mode === "training"
        ? {
            gems: 0,
            xp: brutBase.xp > 0 ? Math.max(1, Math.floor(brutBase.xp / 2)) : 0,
          }
        : {
            gems: brutBase.gems,
            xp: brutBase.xp + bonusChrono,
          };
    const gain = {
      gems: brut.gems,
      xp: xpAvecBooster(brut.xp, boosterActif(profil.xpBoostUntil, maintenant)),
    };
    const serie = serieApresTentative(
      {
        streakCount: profil.streakCount,
        streakFreezes: profil.streakFreezes,
        streakLastDay: profil.streakLastDay,
      },
      aujourdhui
    );
    const bonusProgression = bonusGemmesProgression({
      newStreak: serie.streakCount,
      newXp: profil.xp + gain.xp,
      oldStreak: profil.streakCount,
      oldXp: profil.xp,
    });
    const totalGems = gain.gems + bonusProgression;
    const coeurs = regen.hearts;
    await tx
      .update(quizzlyProfile)
      .set({
        gems: profil.gems + totalGems,
        hearts: coeurs,
        heartsUpdatedAt: regen.heartsUpdatedAt,
        streakBest: recordSerie(serie.streakCount, profil.streakBest),
        streakCount: serie.streakCount,
        streakFreezes: serie.streakFreezes,
        streakLastDay: serie.streakLastDay,
        updatedAt: maintenant,
        xp: profil.xp + gain.xp,
      })
      .where(eq(quizzlyProfile.userId, userId));
    await ajouterXpSemaineDansTx(tx, userId, semaineIso(aujourdhui), gain.xp);
    const retenu = scoreRetenu(
      existant
        ? { correctCount: existant.correctCount, passed: existant.passed }
        : null,
      { correctCount: note.correctCount, passed: note.passed }
    );
    const tentative = construireTentative(quiz.questions, note, maintenant);
    if (existant) {
      await tx
        .update(quizzlyQuizProgress)
        .set({
          completedAt: maintenant,
          correctCount: retenu.correctCount,
          lastAttempt: tentative,
          passed: retenu.passed,
          totalCount: note.totalCount,
        })
        .where(
          and(
            eq(quizzlyQuizProgress.userId, userId),
            eq(quizzlyQuizProgress.quizId, quiz.id)
          )
        );
    } else {
      await tx.insert(quizzlyQuizProgress).values({
        completedAt: maintenant,
        correctCount: retenu.correctCount,
        lastAttempt: tentative,
        passed: retenu.passed,
        quizId: quiz.id,
        totalCount: note.totalCount,
        userId,
      });
    }
    if (attemptId) {
      await tx
        .update(quizzlyQuizAttempt)
        .set({
          answers: reponses.map((r) => ({
            questionId: r.questionId,
            selectedIndexes: [...r.selectedIndexes],
            ...(r.textAnswer || r.matchingPairs
              ? {
                  value: {
                    ...(r.textAnswer ? { textAnswer: r.textAnswer } : {}),
                    ...(r.matchingPairs
                      ? { matchingPairs: r.matchingPairs }
                      : {}),
                  },
                }
              : {}),
          })),
          completedAt: maintenant,
          correctCount: note.correctCount,
          ...(elapsedMs === undefined ? {} : { durationMs: elapsedMs }),
          gemsAwarded: gain.gems,
          mode,
          status: "completed",
          totalCount: note.totalCount,
          updatedAt: maintenant,
          xpAwarded: gain.xp,
        })
        .where(
          and(
            eq(quizzlyQuizAttempt.id, attemptId),
            eq(quizzlyQuizAttempt.userId, userId)
          )
        );
    } else {
      await tx.insert(quizzlyQuizAttempt).values({
        answers: reponses.map((r) => ({
          questionId: r.questionId,
          selectedIndexes: [...r.selectedIndexes],
          ...(r.textAnswer || r.matchingPairs
            ? {
                value: {
                  ...(r.textAnswer ? { textAnswer: r.textAnswer } : {}),
                  ...(r.matchingPairs
                    ? { matchingPairs: r.matchingPairs }
                    : {}),
                },
              }
            : {}),
        })),
        completedAt: maintenant,
        correctCount: note.correctCount,
        gemsAwarded: gain.gems,
        mode,
        quizId: quiz.id,
        quizKind: "curriculum",
        startedAt: maintenant,
        status: "completed",
        subjectId: quiz.subjectId,
        subjectLabel: quiz.subjectLabel,
        title: quiz.title,
        totalCount: note.totalCount,
        updatedAt: maintenant,
        userId,
        xpAwarded: gain.xp,
      });
    }
    const actives = await quetesDuMoment(maintenant);
    const mouvements = mouvementsQuetes(
      actives,
      aujourdhui,
      semaineIso(aujourdhui),
      {
        bonnesReponses: note.correctCount,
        firstPass: premiere,
        nouveauJour: profil.streakLastDay !== aujourdhui,
        parfait: note.correctCount === note.totalCount,
        serie: serie.streakCount,
      }
    );
    await appliquerMouvementsQuetes(tx, userId, mouvements);
    return {
      ok: true as const,
      resultat: {
        correctCount: note.correctCount,
        gemsAwarded: totalGems,
        hearts: coeurs,
        nextQuizId: note.passed ? suivantQuiz(index, quiz.id) : null,
        passed: note.passed,
        results: note.results,
        streakCount: serie.streakCount,
        streakExtended: serie.streakCount > profil.streakCount,
        streakFreezeUsed: serie.streakFreezes < profil.streakFreezes,
        totalCount: note.totalCount,
        xpAwarded: gain.xp,
        newAchievements: [],
      },
    };
  });
  if (!resultat.ok) {
    return resultat;
  }
  let nouveaux: SuccesDebloque[] = [];
  try {
    nouveaux = await attribuerSucces(userId);
  } catch (error) {
    // Le quiz est déjà enregistré : un échec du décor de succès ne doit pas
    // transformer une validation réussie en erreur 500.
    console.error("attribuerSucces", error);
  }
  const streakExtended = resultat.resultat.streakExtended;
  const streakFreezeUsed = resultat.resultat.streakFreezeUsed;
  if (streakExtended || streakFreezeUsed) {
    void notifierSerieQuizzly({
      freezeUsed: streakFreezeUsed,
      jour: aujourdhui,
      streakCount: resultat.resultat.streakCount,
      userId,
    });
  }
  const [profilPourRappel] = await db
    .select({ preferences: quizzlyProfile.preferences })
    .from(quizzlyProfile)
    .where(eq(quizzlyProfile.userId, userId))
    .limit(1);
  const prefs = normaliserPreferencesQuizzly(profilPourRappel?.preferences);
  void planifierRappelQuotidienQuizzly({
    maintenant,
    playedToday: true,
    remindersEnabled: prefs.reminders,
    userId,
  });

  const fautesSrs = note.results
    .filter((ligne) => !ligne.correct)
    .map((ligne) => {
      const question = quiz.questions.find((q) => q.id === ligne.questionId);
      const reponseAttendue = question
        ? extraireReponseAttendueTexte(question)
        : (ligne.expectedText ?? "");
      return {
        answer: reponseAttendue,
        explanation: ligne.explanation,
        question: question?.question ?? "",
        questionId: ligne.questionId,
      };
    })
    .filter((m) => m.question && m.answer);

  if (fautesSrs.length > 0) {
    await enregistrerCartesErreursQuiz({
      mistakes: fautesSrs,
      now: maintenant,
      quizId: quiz.id,
      subjectId: quiz.subjectId,
      subjectLabel: quiz.subjectLabel,
      title: `${quiz.chapterTitle} · ${quiz.title}`,
      userId,
    }).catch(() => undefined);
  }

  return {
    ok: true,
    resultat: { ...resultat.resultat, newAchievements: nouveaux },
  };
}

export async function traiterReponseQuestion(params: {
  answers?: readonly SubmittedAnswer[];
  attemptId?: string;
  correct: boolean;
  correction?: {
    correct: boolean;
    expectedIndexes: number[];
    expectedText?: string;
    explanation: string;
    givenIndexes: number[];
    givenValue?: unknown;
  };
  mode?: QuizPlayMode;
  questionId?: string;
  quiz: LoadedQuiz;
  userId: string;
}): Promise<{
  alreadyRevealed?: boolean;
  correct?: boolean;
  expectedIndexes?: number[];
  expectedText?: string;
  explanation?: string;
  gameOver: boolean;
  givenIndexes?: number[];
  hearts: number;
}> {
  await dbReady();
  const db = getDb();
  const maintenant = new Date();
  const mode: QuizPlayMode = params.mode ?? "standard";
  const lockKey = `quizzly-reveal:${params.userId}:${params.quiz.id}`;

  const outcome = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint)`
    );
    await tx
      .insert(quizzlyProfile)
      .values({ userId: params.userId })
      .onConflictDoNothing({
        target: quizzlyProfile.userId,
      });
    const [profil] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, params.userId))
      .for("update")
      .limit(1);

    if (!profil) {
      throw new Error("Profil Quizzly introuvable.");
    }

    const regen = regeneratedHearts(
      profil.hearts,
      profil.heartsUpdatedAt,
      maintenant
    );

    // Localiser ou créer atomiquement la tentative en cours pour rendre
    // `phase: reveal` strictement idempotent par (tentative, questionId).
    let attemptRow = params.attemptId
      ? (
          await tx
            .select()
            .from(quizzlyQuizAttempt)
            .where(
              and(
                eq(quizzlyQuizAttempt.id, params.attemptId),
                eq(quizzlyQuizAttempt.userId, params.userId),
                eq(quizzlyQuizAttempt.quizId, params.quiz.id)
              )
            )
            .for("update")
            .limit(1)
        )[0]
      : (
          await tx
            .select()
            .from(quizzlyQuizAttempt)
            .where(
              and(
                eq(quizzlyQuizAttempt.userId, params.userId),
                eq(quizzlyQuizAttempt.quizId, params.quiz.id),
                eq(quizzlyQuizAttempt.status, "in_progress")
              )
            )
            .orderBy(desc(quizzlyQuizAttempt.startedAt))
            .for("update")
            .limit(1)
        )[0];

    if (!attemptRow) {
      const [created] = await tx
        .insert(quizzlyQuizAttempt)
        .values({
          mode,
          quizId: params.quiz.id,
          quizKind: "curriculum",
          status: "in_progress",
          subjectId: params.quiz.subjectId,
          subjectLabel: params.quiz.subjectLabel,
          title: params.quiz.title,
          totalCount: params.quiz.questions.length,
          userId: params.userId,
        })
        .returning();
      attemptRow = created;
    }

    const qId = params.questionId;
    const dejaRevelee = qId ? attemptRow?.revealedAnswers?.[qId] : undefined;
    if (dejaRevelee) {
      return {
        alreadyRevealed: true,
        correct: dejaRevelee.correct,
        expectedIndexes: dejaRevelee.expectedIndexes,
        ...(dejaRevelee.expectedText
          ? { expectedText: dejaRevelee.expectedText }
          : {}),
        explanation: dejaRevelee.explanation,
        gameOver:
          mode !== "training" &&
          (attemptRow.status === "game_over" || regen.hearts <= 0),
        givenIndexes: dejaRevelee.givenIndexes,
        hearts: regen.hearts,
      };
    }

    if (attemptRow && attemptRow.status !== "in_progress") {
      return {
        alreadyRevealed: true,
        gameOver:
          mode !== "training" &&
          (attemptRow.status === "game_over" || regen.hearts <= 0),
        hearts: regen.hearts,
      };
    }

    const revealedMap: Record<string, QuizzlyRevealedAnswer> = {
      ...(attemptRow?.revealedAnswers ?? {}),
    };
    const nextAnswers = (params.answers ?? []).map((a) => ({
      questionId: a.questionId,
      selectedIndexes: [...a.selectedIndexes],
      ...(a.textAnswer || a.matchingPairs
        ? {
            value: {
              ...(a.textAnswer ? { textAnswer: a.textAnswer } : {}),
              ...(a.matchingPairs ? { matchingPairs: a.matchingPairs } : {}),
            },
          }
        : {}),
    }));

    if (params.correct || mode === "training") {
      if (regen.changed) {
        await tx
          .update(quizzlyProfile)
          .set({
            hearts: regen.hearts,
            heartsUpdatedAt: regen.heartsUpdatedAt,
            updatedAt: maintenant,
          })
          .where(eq(quizzlyProfile.userId, params.userId));
      }
      if (attemptRow && qId && params.correction) {
        revealedMap[qId] = {
          correct: params.correct,
          expectedIndexes: params.correction.expectedIndexes,
          ...(params.correction.expectedText
            ? { expectedText: params.correction.expectedText }
            : {}),
          explanation: params.correction.explanation,
          givenIndexes: params.correction.givenIndexes,
          ...(params.correction.givenValue === undefined
            ? {}
            : { givenValue: params.correction.givenValue }),
          heartDebited: false,
          revealedAt: maintenant.toISOString(),
        };
        await tx
          .update(quizzlyQuizAttempt)
          .set({
            answers: nextAnswers.length > 0 ? nextAnswers : attemptRow.answers,
            revealedAnswers: revealedMap,
            updatedAt: maintenant,
          })
          .where(eq(quizzlyQuizAttempt.id, attemptRow.id));
      }
      return {
        gameOver: mode !== "training" && regen.hearts <= 0,
        hearts: regen.hearts,
      };
    }

    const coeurs = Math.max(0, regen.hearts - 1);
    const gameOver = coeurs <= 0;
    const heartsUpdatedAt =
      regen.hearts >= HEARTS_MAX ? maintenant : regen.heartsUpdatedAt;

    await tx
      .update(quizzlyProfile)
      .set({
        hearts: coeurs,
        heartsUpdatedAt,
        updatedAt: maintenant,
      })
      .where(eq(quizzlyProfile.userId, params.userId));

    if (attemptRow && qId && params.correction) {
      revealedMap[qId] = {
        correct: false,
        expectedIndexes: params.correction.expectedIndexes,
        ...(params.correction.expectedText
          ? { expectedText: params.correction.expectedText }
          : {}),
        explanation: params.correction.explanation,
        givenIndexes: params.correction.givenIndexes,
        ...(params.correction.givenValue === undefined
          ? {}
          : { givenValue: params.correction.givenValue }),
        heartDebited: true,
        revealedAt: maintenant.toISOString(),
      };
      await tx
        .update(quizzlyQuizAttempt)
        .set({
          answers: nextAnswers.length > 0 ? nextAnswers : attemptRow.answers,
          ...(gameOver ? { completedAt: maintenant, status: "game_over" } : {}),
          revealedAnswers: revealedMap,
          updatedAt: maintenant,
        })
        .where(eq(quizzlyQuizAttempt.id, attemptRow.id));
    }

    if (gameOver) {
      const aujourdhui = jourParis(maintenant);
      const semaine = semaineIso(aujourdhui);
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
          streakBest: recordSerie(serie.streakCount, profil.streakBest),
          streakCount: serie.streakCount,
          streakFreezes: serie.streakFreezes,
          streakLastDay: serie.streakLastDay,
          updatedAt: maintenant,
        })
        .where(eq(quizzlyProfile.userId, params.userId));

      const actives = await quetesDuMoment(maintenant);
      const mouvements = mouvementsQuetes(actives, aujourdhui, semaine, {
        bonnesReponses: 0,
        firstPass: false,
        nouveauJour: profil.streakLastDay !== aujourdhui,
        parfait: false,
        serie: serie.streakCount,
      });
      await appliquerMouvementsQuetes(tx, params.userId, mouvements);

      const parId = new Map(params.quiz.questions.map((q) => [q.id, q]));
      const reponses = params.answers ?? [];
      let correctCount = 0;
      const results = reponses.map((rep) => {
        const q = parId.get(rep.questionId);
        const correction = q
          ? corrigerQuestion(q, rep.selectedIndexes)
          : { correct: false, expectedIndexes: [], givenIndexes: [] };
        if (correction.correct) {
          correctCount++;
        }
        return {
          correct: correction.correct,
          expectedIndexes: correction.expectedIndexes,
          givenIndexes: correction.givenIndexes,
          questionId: rep.questionId,
        };
      });

      if (attemptRow) {
        await tx
          .update(quizzlyQuizAttempt)
          .set({
            correctCount,
            updatedAt: maintenant,
          })
          .where(eq(quizzlyQuizAttempt.id, attemptRow.id));
      }

      const tentative = construireTentative(
        params.quiz.questions,
        {
          correctCount,
          passed: false,
          results,
          totalCount: params.quiz.questions.length,
        },
        maintenant
      );

      const [existant] = await tx
        .select()
        .from(quizzlyQuizProgress)
        .where(
          and(
            eq(quizzlyQuizProgress.userId, params.userId),
            eq(quizzlyQuizProgress.quizId, params.quiz.id)
          )
        )
        .for("update")
        .limit(1);

      const retenu = scoreRetenu(
        existant
          ? { correctCount: existant.correctCount, passed: existant.passed }
          : null,
        { correctCount, passed: false }
      );

      if (existant) {
        await tx
          .update(quizzlyQuizProgress)
          .set({
            completedAt: maintenant,
            correctCount: retenu.correctCount,
            lastAttempt: tentative,
            passed: retenu.passed,
            totalCount: params.quiz.questions.length,
          })
          .where(
            and(
              eq(quizzlyQuizProgress.userId, params.userId),
              eq(quizzlyQuizProgress.quizId, params.quiz.id)
            )
          );
      } else {
        await tx.insert(quizzlyQuizProgress).values({
          completedAt: maintenant,
          correctCount: retenu.correctCount,
          lastAttempt: tentative,
          passed: retenu.passed,
          quizId: params.quiz.id,
          totalCount: params.quiz.questions.length,
          userId: params.userId,
        });
      }
    }

    return {
      gameOver,
      hearts: coeurs,
      streakExtended:
        gameOver && profil.streakLastDay !== jourParis(maintenant),
    };
  });

  if (outcome.gameOver) {
    try {
      await attribuerSucces(params.userId);
    } catch (error) {
      console.error("traiterReponseQuestion attribuerSucces", error);
    }
  }

  if (!params.correct && params.questionId) {
    const q = params.quiz.questions.find(
      (item) => item.id === params.questionId
    );
    if (q) {
      await enregistrerCartesErreursQuiz({
        mistakes: [
          {
            answer: extraireReponseAttendueTexte(q),
            explanation: q.explanation,
            question: q.question,
            questionId: q.id,
          },
        ],
        now: maintenant,
        quizId: params.quiz.id,
        subjectId: params.quiz.subjectId,
        subjectLabel: params.quiz.subjectLabel,
        title: `${params.quiz.chapterTitle} · ${params.quiz.title}`,
        userId: params.userId,
      }).catch(() => undefined);
    }
  }

  return {
    alreadyRevealed: (outcome as { alreadyRevealed?: boolean }).alreadyRevealed,
    correct: (outcome as { correct?: boolean }).correct,
    expectedIndexes: (outcome as { expectedIndexes?: number[] })
      .expectedIndexes,
    expectedText: (outcome as { expectedText?: string }).expectedText,
    explanation: (outcome as { explanation?: string }).explanation,
    gameOver: outcome.gameOver,
    givenIndexes: (outcome as { givenIndexes?: number[] }).givenIndexes,
    hearts: outcome.hearts,
  };
}
