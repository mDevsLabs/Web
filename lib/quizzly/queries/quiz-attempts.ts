/**
 * Progression Quizzly, par compte.
 *
 * Cœurs, gemmes, série et quêtes sont décidés ici, dans une transaction
 * qui verrouille la ligne du profil. Le client envoie des réponses ;
 * il n'envoie ni score, ni récompense.
 */

import "server-only";

import { and, eq } from "drizzle-orm";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  quizzlyProfile,
  quizzlyQuest,
  quizzlyQuizProgress,
} from "@/lib/db/schema";
import type { SuccesDebloque } from "@/lib/quizzly/achievements";
import { construireTentative, scoreRetenu } from "@/lib/quizzly/coach";
import { corrigerQuestion, corrigerQuiz } from "@/lib/quizzly/grade";
import { assurerSiege, cloreLiguesEchues } from "@/lib/quizzly/league-store";
import {
  analyserIdentifiantQuiz,
  type CurriculumIndex,
  type LoadedQuiz,
  precedentQuiz,
  suivantQuiz,
} from "@/lib/quizzly/load";
import { estAnneeScolaire } from "@/lib/quizzly/program";
import {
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
import type { SubmittedAnswer } from "@/lib/quizzly/schema";
import { matiereSuivie, normaliserMatieres } from "@/lib/quizzly/subjects";
import {
  ajouterXpSemaineDansTx,
  assurerProfil,
  attribuerSucces,
  type ResultatQuiz,
} from "./profile-and-stats";
import { quetesDuMoment } from "./quests-shop-reports";

export async function soumettreQuiz(
  userId: string,
  index: CurriculumIndex,
  quiz: LoadedQuiz,
  reponses: SubmittedAnswer[]
): Promise<
  | { code: "locked" | "no_hearts" | "subject"; ok: false }
  | { ok: true; resultat: ResultatQuiz }
> {
  const note = corrigerQuiz(quiz.questions, reponses);
  const maintenant = new Date();
  const aujourdhui = jourParis(maintenant);
  await cloreLiguesEchues(maintenant);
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
    if (regen.hearts <= 0) {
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
    const brut = premiere
      ? recompensesPremiereValidation(note.correctCount)
      : { gems: 0, xp: 0 };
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
    const coeurs = regen.hearts;
    await tx
      .update(quizzlyProfile)
      .set({
        gems: profil.gems + gain.gems,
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
    // optimizer-ignore-n1: mouvements bornés à 3 quêtes actives max
    for (const mouvement of mouvements) {
      const [quete] = await tx
        .select()
        .from(quizzlyQuest)
        .where(
          and(
            eq(quizzlyQuest.userId, userId),
            eq(quizzlyQuest.questKey, mouvement.cle)
          )
        )
        .for("update")
        .limit(1);
      if (!quete) {
        await tx.insert(quizzlyQuest).values({
          progress: mouvement.valeur,
          questKey: mouvement.cle,
          userId,
        });
      } else if (mouvement.mode === "add") {
        await tx
          .update(quizzlyQuest)
          .set({ progress: quete.progress + mouvement.valeur })
          .where(
            and(
              eq(quizzlyQuest.userId, userId),
              eq(quizzlyQuest.questKey, mouvement.cle)
            )
          );
      } else {
        await tx
          .update(quizzlyQuest)
          .set({ progress: Math.max(quete.progress, mouvement.valeur) })
          .where(
            and(
              eq(quizzlyQuest.userId, userId),
              eq(quizzlyQuest.questKey, mouvement.cle)
            )
          );
      }
    }
    return {
      ok: true as const,
      resultat: {
        correctCount: note.correctCount,
        gemsAwarded: gain.gems,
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
  return {
    ok: true,
    resultat: { ...resultat.resultat, newAchievements: nouveaux },
  };
}

export async function traiterReponseQuestion(params: {
  answers?: readonly {
    questionId: string;
    selectedIndexes: readonly number[];
  }[];
  correct: boolean;
  quiz: LoadedQuiz;
  userId: string;
}): Promise<{ gameOver: boolean; hearts: number }> {
  await dbReady();
  const db = getDb();
  const maintenant = new Date();

  return db.transaction(async (tx) => {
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

    if (params.correct) {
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
      return {
        gameOver: regen.hearts <= 0,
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

    if (gameOver) {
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
    };
  });
}
