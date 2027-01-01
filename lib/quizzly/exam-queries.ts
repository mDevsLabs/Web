import "server-only";

import { and, desc, eq, like } from "drizzle-orm";
import { dbReady, getDb } from "@/lib/db/queries/connection";
import {
  type QuizzlyExamQuestionRef,
  quizzlyCardReview,
  quizzlyExamSession,
  quizzlyProfile,
  quizzlyQuizAttempt,
} from "@/lib/db/schema";
import type { SuccesDebloque } from "@/lib/quizzly/achievements";
import { corrigerQuiz } from "@/lib/quizzly/grade";
import { assurerSiege } from "@/lib/quizzly/league-store";
import { obtenirIndex, obtenirQuiz } from "@/lib/quizzly/load";
import { estAnneeScolaire } from "@/lib/quizzly/program";
import {
  ajouterXpSemaineDansTx,
  assurerProfil,
  attribuerSucces,
} from "@/lib/quizzly/queries/profile-and-stats";
import {
  appliquerMouvementsQuetes,
  quetesDuMoment,
} from "@/lib/quizzly/queries/quests-shop-reports";
import {
  bonusGemmesProgression,
  boosterActif,
  jourParis,
  mouvementsQuetes,
  recordSerie,
  semaineIso,
  serieApresTentative,
  xpAvecBooster,
} from "@/lib/quizzly/rules";
import {
  type PublicQuestion,
  type QuizQuestion,
  type SubmittedAnswer,
  versQuizPublic,
} from "@/lib/quizzly/schema";
import { enregistrerCartesErreursQuiz } from "@/lib/quizzly/srs-queries";

export type ExamType = "brevet_blanc" | "bac_blanc" | "catchup";

export type ExamSessionView = {
  completedAt: string | null;
  durationSeconds: number;
  examType: ExamType;
  expiresAt: string;
  gemsAwarded: number;
  id: string;
  questions: Array<
    PublicQuestion & {
      quizId: string;
      subjectId: string;
      subjectLabel: string;
      title: string;
    }
  >;
  score: number | null;
  startedAt: string;
  status: string;
  subjectIds: string[];
  title: string;
  totalCount: number;
  xpAwarded: number;
};

async function resoudreQuestionsExamen(
  refs: readonly QuizzlyExamQuestionRef[]
) {
  const chargees = new Map<
    string,
    {
      chapterTitle: string;
      id: string;
      questions: QuizQuestion[];
      subjectId: string;
      subjectLabel: string;
      title: string;
      unitTitle: string;
    }
  >();

  const uniqueQuizIds = [...new Set(refs.map((r) => r.quizId))];
  await Promise.all(
    uniqueQuizIds.map(async (qId) => {
      const quiz = await obtenirQuiz(qId);
      if (quiz) {
        chargees.set(qId, quiz);
      }
    })
  );

  const items: Array<{
    pub: PublicQuestion;
    quizId: string;
    raw: QuizQuestion;
    subjectId: string;
    subjectLabel: string;
    title: string;
  }> = [];

  for (const ref of refs) {
    const qz = chargees.get(ref.quizId);
    const raw = qz?.questions.find((q) => q.id === ref.questionId);
    if (!qz || !raw) continue;
    const pub = versQuizPublic({
      chapterTitle: qz.chapterTitle,
      id: `${ref.quizId}::${ref.questionId}`,
      questions: [{ ...raw, id: "q1" }],
      subjectLabel: qz.subjectLabel,
      title: qz.title,
      unitTitle: qz.unitTitle,
    }).questions[0];
    if (!pub) continue;
    items.push({
      pub: { ...pub, id: `${ref.quizId}::${ref.questionId}` },
      quizId: ref.quizId,
      raw: { ...raw, id: `${ref.quizId}::${ref.questionId}` },
      subjectId: ref.subjectId,
      subjectLabel: ref.subjectLabel,
      title: ref.title,
    });
  }

  return items;
}

export async function listerSessionsExamen(userId: string) {
  await dbReady();
  const db = getDb();
  return db
    .select({
      completedAt: quizzlyExamSession.completedAt,
      durationSeconds: quizzlyExamSession.durationSeconds,
      examType: quizzlyExamSession.examType,
      expiresAt: quizzlyExamSession.expiresAt,
      gemsAwarded: quizzlyExamSession.gemsAwarded,
      id: quizzlyExamSession.id,
      score: quizzlyExamSession.score,
      startedAt: quizzlyExamSession.startedAt,
      status: quizzlyExamSession.status,
      subjectIds: quizzlyExamSession.subjectIds,
      title: quizzlyExamSession.title,
      totalCount: quizzlyExamSession.totalCount,
      xpAwarded: quizzlyExamSession.xpAwarded,
    })
    .from(quizzlyExamSession)
    .where(eq(quizzlyExamSession.userId, userId))
    .orderBy(desc(quizzlyExamSession.startedAt))
    .limit(20);
}

export async function demarrerSessionExamen(params: {
  durationSeconds?: number;
  examType: ExamType;
  questionCount?: number;
  subjectIds?: string[];
  userId: string;
}): Promise<ExamSessionView | { message: string; ok: false }> {
  const profil = await assurerProfil(params.userId);
  const index = await obtenirIndex();
  const annee = estAnneeScolaire(profil.schoolYear) ? profil.schoolYear : "6e";
  const matieres = index.parAnnee.get(annee) ?? [];
  const cibleIds =
    params.subjectIds && params.subjectIds.length > 0
      ? params.subjectIds
      : matieres.map((m) => m.id);
  const cibleSet = new Set(cibleIds);
  const nbQuestions = Math.min(30, Math.max(5, params.questionCount ?? 15));
  const durationSeconds = Math.min(
    7200,
    Math.max(180, params.durationSeconds ?? nbQuestions * 60)
  );

  const refs: QuizzlyExamQuestionRef[] = [];
  const db = getDb();

  if (params.examType === "catchup") {
    const mistakeCards = await db
      .select({
        cardId: quizzlyCardReview.cardId,
        cardMetadata: quizzlyCardReview.cardMetadata,
      })
      .from(quizzlyCardReview)
      .where(
        and(
          eq(quizzlyCardReview.userId, params.userId),
          like(quizzlyCardReview.cardId, "mistake:%")
        )
      )
      .orderBy(quizzlyCardReview.dueAt)
      .limit(40);

    for (const card of mistakeCards) {
      if (refs.length >= nbQuestions) break;
      const withoutPrefix = card.cardId.replace(/^mistake:/, "");
      const lastColon = withoutPrefix.lastIndexOf(":");
      if (lastColon <= 0) continue;
      const quizId = withoutPrefix.slice(0, lastColon);
      const questionId = withoutPrefix.slice(lastColon + 1);
      const meta = index.quizzes.get(quizId);
      if (!meta) continue;
      if (cibleIds.length > 0 && !cibleSet.has(meta.subjectId)) continue;
      refs.push({
        questionId,
        quizId,
        subjectId: meta.subjectId,
        subjectLabel: meta.subjectLabel,
        title: `${meta.chapterTitle} · ${meta.title}`,
      });
    }
  }

  // Compléter ou tirer pour Brevet / Bac blanc depuis le programme du niveau
  if (refs.length < nbQuestions) {
    const pool = [...index.quizzes.values()].filter(
      (q) =>
        q.year === annee && (cibleSet.size === 0 || cibleSet.has(q.subjectId))
    );
    const step = Math.max(1, Math.floor(pool.length / nbQuestions));
    const deja = new Set(refs.map((r) => `${r.quizId}:${r.questionId}`));
    for (
      let cursor = 0;
      cursor < pool.length && refs.length < nbQuestions;
      cursor += step
    ) {
      const qz = pool[cursor];
      if (!qz) continue;
      const loaded = await obtenirQuiz(qz.id);
      if (!loaded || loaded.questions.length === 0) continue;
      const picked =
        loaded.questions[(refs.length * 3) % loaded.questions.length] ??
        loaded.questions[0];
      if (!picked) continue;
      const key = `${qz.id}:${picked.id}`;
      if (deja.has(key)) continue;
      deja.add(key);
      refs.push({
        questionId: picked.id,
        quizId: qz.id,
        subjectId: qz.subjectId,
        subjectLabel: qz.subjectLabel,
        title: `${qz.chapterTitle} · ${qz.title}`,
      });
    }
  }

  if (refs.length === 0) {
    return {
      message: "Aucune question disponible pour lancer cette session.",
      ok: false,
    };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + durationSeconds * 1000);
  const titre =
    params.examType === "brevet_blanc"
      ? "Brevet blanc Quizzly"
      : params.examType === "bac_blanc"
        ? "Bac blanc Quizzly"
        : "Quiz de rattrapage ciblé";

  const [created] = await db
    .insert(quizzlyExamSession)
    .values({
      durationSeconds,
      examType: params.examType,
      expiresAt,
      questionRefs: refs,
      startedAt: now,
      status: "in_progress",
      subjectIds: cibleIds,
      title: titre,
      totalCount: refs.length,
      userId: params.userId,
    })
    .returning();

  if (!created) {
    return { message: "Impossible de créer la session d'examen.", ok: false };
  }

  const items = await resoudreQuestionsExamen(refs);
  return {
    completedAt: null,
    durationSeconds: created.durationSeconds,
    examType: created.examType as ExamType,
    expiresAt: created.expiresAt.toISOString(),
    gemsAwarded: 0,
    id: created.id,
    questions: items.map((item) => ({
      ...item.pub,
      quizId: item.quizId,
      subjectId: item.subjectId,
      subjectLabel: item.subjectLabel,
      title: item.title,
    })),
    score: null,
    startedAt: created.startedAt.toISOString(),
    status: created.status,
    subjectIds: created.subjectIds,
    title: created.title,
    totalCount: created.totalCount,
    xpAwarded: 0,
  };
}

export async function lireSessionExamen(
  userId: string,
  sessionId: string
): Promise<ExamSessionView | null> {
  await dbReady();
  const db = getDb();
  const [session] = await db
    .select()
    .from(quizzlyExamSession)
    .where(
      and(
        eq(quizzlyExamSession.id, sessionId),
        eq(quizzlyExamSession.userId, userId)
      )
    )
    .limit(1);
  if (!session) return null;

  const items = await resoudreQuestionsExamen(session.questionRefs);
  return {
    completedAt: session.completedAt?.toISOString() ?? null,
    durationSeconds: session.durationSeconds,
    examType: session.examType as ExamType,
    expiresAt: session.expiresAt.toISOString(),
    gemsAwarded: session.gemsAwarded,
    id: session.id,
    questions: items.map((item) => ({
      ...item.pub,
      quizId: item.quizId,
      subjectId: item.subjectId,
      subjectLabel: item.subjectLabel,
      title: item.title,
    })),
    score: session.score,
    startedAt: session.startedAt.toISOString(),
    status: session.status,
    subjectIds: session.subjectIds,
    title: session.title,
    totalCount: session.totalCount,
    xpAwarded: session.xpAwarded,
  };
}

function deserialiserReponsesPersistees(
  stored:
    | Array<{
        questionId: string;
        selectedIndexes: number[];
        value?: unknown;
      }>
    | null
    | undefined
): SubmittedAnswer[] {
  if (!Array.isArray(stored)) {
    return [];
  }
  return stored.map((entry) => {
    const val =
      entry.value && typeof entry.value === "object"
        ? (entry.value as {
            matchingPairs?: Record<string, string>;
            textAnswer?: string;
          })
        : null;
    return {
      questionId: entry.questionId,
      selectedIndexes: Array.isArray(entry.selectedIndexes)
        ? [...entry.selectedIndexes]
        : [],
      ...(val?.textAnswer ? { textAnswer: val.textAnswer } : {}),
      ...(val?.matchingPairs ? { matchingPairs: val.matchingPairs } : {}),
    };
  });
}

function resultatExamenCanonique(
  sessionRow: {
    answers: Array<{
      questionId: string;
      selectedIndexes: number[];
      value?: unknown;
    }>;
    gemsAwarded: number;
    score: number | null;
    status: string;
    totalCount: number;
    xpAwarded: number;
  },
  items: Array<{ raw: QuizQuestion }>
) {
  const canonicalGrade = corrigerQuiz(
    items.map((i) => i.raw),
    deserialiserReponsesPersistees(sessionRow.answers)
  );
  const totalCount = sessionRow.totalCount || items.length;
  const correctCount = sessionRow.score ?? canonicalGrade.correctCount;
  const passed = totalCount > 0 ? correctCount / totalCount >= 0.6 : false;
  return {
    alreadyCompleted: sessionRow.status === "completed",
    correctCount,
    expired: sessionRow.status === "expired",
    gemsAwarded: sessionRow.gemsAwarded,
    newAchievements: [] as SuccesDebloque[],
    passed: sessionRow.status === "expired" ? false : passed,
    results: canonicalGrade.results,
    status: sessionRow.status,
    totalCount,
    xpAwarded: sessionRow.xpAwarded,
  };
}

export async function terminerSessionExamen(params: {
  answers: SubmittedAnswer[];
  sessionId: string;
  userId: string;
}) {
  await assurerProfil(params.userId);
  const now = new Date();
  await assurerSiege(params.userId, now);
  const db = getDb();
  const aujourdhui = jourParis(now);
  const semaine = semaineIso(aujourdhui);

  const [sessionRow] = await db
    .select()
    .from(quizzlyExamSession)
    .where(
      and(
        eq(quizzlyExamSession.id, params.sessionId),
        eq(quizzlyExamSession.userId, params.userId)
      )
    )
    .limit(1);

  if (!sessionRow) {
    return null;
  }

  const items = await resoudreQuestionsExamen(sessionRow.questionRefs);

  // C-08 : résultat strictement idempotent dérivé uniquement des réponses persistées.
  if (sessionRow.status === "completed" || sessionRow.status === "expired") {
    return resultatExamenCanonique(sessionRow, items);
  }

  const grade = corrigerQuiz(
    items.map((i) => i.raw),
    params.answers
  );
  const ratio = items.length > 0 ? grade.correctCount / items.length : 0;
  const passed = ratio >= 0.6;

  const baseXp =
    sessionRow.examType === "catchup"
      ? Math.max(5, Math.round(ratio * 20))
      : Math.max(10, Math.round(ratio * 40));
  const baseGems = passed ? (sessionRow.examType === "catchup" ? 5 : 12) : 2;

  const txOutcome = await db.transaction(async (tx) => {
    const [lockedSession] = await tx
      .select()
      .from(quizzlyExamSession)
      .where(
        and(
          eq(quizzlyExamSession.id, params.sessionId),
          eq(quizzlyExamSession.userId, params.userId)
        )
      )
      .for("update")
      .limit(1);

    if (!lockedSession) {
      return { kind: "missing" as const };
    }

    if (
      lockedSession.status === "completed" ||
      lockedSession.status === "expired"
    ) {
      return {
        kind: "canonical" as const,
        session: lockedSession,
      };
    }

    // C-07 : vérification stricte de l'expiration sous verrou transactionnel.
    if (now.getTime() > lockedSession.expiresAt.getTime()) {
      const [expiredRow] = await tx
        .update(quizzlyExamSession)
        .set({
          completedAt: now,
          gemsAwarded: 0,
          status: "expired",
          xpAwarded: 0,
        })
        .where(eq(quizzlyExamSession.id, lockedSession.id))
        .returning();
      return {
        kind: "canonical" as const,
        session: expiredRow ?? {
          ...lockedSession,
          gemsAwarded: 0,
          status: "expired",
          xpAwarded: 0,
        },
      };
    }

    const [profil] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, params.userId))
      .for("update")
      .limit(1);

    if (!profil) {
      throw new Error("Profil Quizzly introuvable.");
    }

    const xpAwarded = xpAvecBooster(
      baseXp,
      boosterActif(profil.xpBoostUntil, now)
    );
    const serie = serieApresTentative(
      {
        streakCount: profil.streakCount,
        streakFreezes: profil.streakFreezes,
        streakLastDay: profil.streakLastDay,
      },
      aujourdhui
    );
    const gemsAwarded =
      baseGems +
      bonusGemmesProgression({
        newStreak: serie.streakCount,
        newXp: profil.xp + xpAwarded,
        oldStreak: profil.streakCount,
        oldXp: profil.xp,
      });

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

    await tx
      .update(quizzlyExamSession)
      .set({
        answers: params.answers.map((a) => ({
          questionId: a.questionId,
          selectedIndexes: [...a.selectedIndexes],
          ...(a.textAnswer || a.matchingPairs
            ? {
                value: {
                  ...(a.textAnswer ? { textAnswer: a.textAnswer } : {}),
                  ...(a.matchingPairs
                    ? { matchingPairs: a.matchingPairs }
                    : {}),
                },
              }
            : {}),
        })),
        completedAt: now,
        gemsAwarded,
        score: grade.correctCount,
        status: "completed",
        xpAwarded,
      })
      .where(eq(quizzlyExamSession.id, lockedSession.id));

    await tx.insert(quizzlyQuizAttempt).values({
      answers: params.answers.map((a) => ({
        questionId: a.questionId,
        selectedIndexes: [...a.selectedIndexes],
      })),
      completedAt: now,
      correctCount: grade.correctCount,
      durationMs: Math.max(
        0,
        now.getTime() - lockedSession.startedAt.getTime()
      ),
      gemsAwarded,
      mode: lockedSession.examType,
      quizId: `exam:${lockedSession.id}`,
      quizKind: "exam",
      startedAt: lockedSession.startedAt,
      status: "completed",
      subjectId: lockedSession.subjectIds[0] ?? "examen",
      subjectLabel: lockedSession.title,
      title: lockedSession.title,
      totalCount: lockedSession.totalCount,
      updatedAt: now,
      userId: params.userId,
      xpAwarded,
    });

    const actives = await quetesDuMoment(now);
    const mouvements = mouvementsQuetes(actives, aujourdhui, semaine, {
      bonnesReponses: Math.round(ratio * 10),
      firstPass: passed,
      nouveauJour: profil.streakLastDay !== aujourdhui,
      parfait: grade.correctCount === items.length,
      serie: serie.streakCount,
    });
    await appliquerMouvementsQuetes(tx, params.userId, mouvements);

    return {
      gemsAwarded,
      kind: "completed" as const,
      xpAwarded,
    };
  });

  if (txOutcome.kind === "missing") {
    return null;
  }
  if (txOutcome.kind === "canonical") {
    return resultatExamenCanonique(txOutcome.session, items);
  }

  const wrongMistakes = grade.results
    .filter((r) => !r.correct)
    .map((r) => {
      const item = items.find((i) => i.raw.id === r.questionId);
      const ans =
        r.expectedText ||
        r.expectedIndexes
          .map((idx) => item?.raw.options[idx])
          .filter(Boolean)
          .join(" / ");
      return {
        answer: ans,
        explanation: r.explanation,
        question: item?.raw.question ?? "",
        questionId: r.questionId.split("::")[1] ?? r.questionId,
        quizId: item?.quizId ?? `exam:${params.sessionId}`,
        subjectId: item?.subjectId,
        subjectLabel: item?.subjectLabel ?? "Examen",
        title: item?.title ?? "Examen blanc",
      };
    })
    .filter((m) => m.question && m.answer);

  if (wrongMistakes.length > 0) {
    for (const m of wrongMistakes.slice(0, 10)) {
      await enregistrerCartesErreursQuiz({
        mistakes: [
          {
            answer: m.answer,
            explanation: m.explanation,
            question: m.question,
            questionId: m.questionId,
          },
        ],
        now,
        quizId: m.quizId,
        subjectId: m.subjectId,
        subjectLabel: m.subjectLabel,
        title: m.title,
        userId: params.userId,
      }).catch(() => undefined);
    }
  }

  let newAchievements: SuccesDebloque[] = [];
  try {
    newAchievements = await attribuerSucces(params.userId);
  } catch (error) {
    console.error("terminerSessionExamen attribuerSucces", error);
  }

  return {
    alreadyCompleted: false,
    correctCount: grade.correctCount,
    expired: false,
    gemsAwarded: txOutcome.gemsAwarded,
    newAchievements,
    passed,
    results: grade.results,
    status: "completed",
    totalCount: items.length,
    xpAwarded: txOutcome.xpAwarded,
  };
}
