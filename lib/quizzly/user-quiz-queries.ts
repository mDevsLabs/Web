import "server-only";

import { generateText } from "ai";
import { and, desc, eq, like } from "drizzle-orm";
import { extractDocument } from "@/lib/agent/tools/internal/extract";
import { resolveBillableTotal } from "@/lib/agent/usage";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import {
  getLanguageModel,
  resolveTierCompatibleModelId,
} from "@/lib/ai/providers";
import { reserveWeeklyTokenQuota } from "@/lib/chat/auth";
import { recordTokenUsage } from "@/lib/db/queries";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type QuizzlyUserQuestion,
  type QuizzlyUserQuizRow,
  type QuizzlyUserSyntheseRow,
  quizzlyCardReview,
  quizzlyProfile,
  quizzlyQuizAttempt,
  quizzlyUserQuiz,
  quizzlyUserSynthese,
} from "@/lib/db/schema";
import type { SuccesDebloque } from "@/lib/quizzly/achievements";
import {
  COURSE_PREVIEW_CHARS,
  type CourseSourceKind,
  generatedCoursePayloadSchema,
  MAX_COURSE_TEXT_CHARS,
  validateCourseText,
  validateCourseUploadBounds,
} from "@/lib/quizzly/import-course-pure";
import { assurerSiege } from "@/lib/quizzly/league-store";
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
  recompensesPremiereValidationNormalisee,
  recordSerie,
  semaineIso,
  serieApresTentative,
  xpAvecBooster,
} from "@/lib/quizzly/rules";
import { enregistrerCartesErreursQuiz } from "@/lib/quizzly/srs-queries";

/**
 * Import de cours personnels Quizzly (PDF/DOCX/texte), génération serveur de
 * quiz + synthèse, validation anti-triche via `rules.ts` et suppression RGPD.
 */

export async function extractCourseDocumentForPreview(params: {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
}): Promise<
  | {
      charCount: number;
      kind: CourseSourceKind;
      ok: true;
      preview: string;
      truncated: boolean;
    }
  | { message: string; ok: false; status: number }
> {
  const bounds = validateCourseUploadBounds({
    bytesLength: params.bytes.length,
    filename: params.filename,
    mimeType: params.mimeType,
  });
  if (!bounds.ok) {
    return bounds;
  }

  try {
    const extracted = await extractDocument({
      buffer: Buffer.from(params.bytes),
      contentType: params.mimeType,
      maxChars: MAX_COURSE_TEXT_CHARS,
      url: `file:///${encodeURIComponent(params.filename)}`,
    });
    const text = (extracted.data?.text || "").trim();
    const textCheck = validateCourseText(text);
    if (!textCheck.ok) {
      return { message: textCheck.message, ok: false, status: 400 };
    }
    return {
      charCount: textCheck.text.length,
      kind: bounds.kind,
      ok: true,
      preview: textCheck.text.slice(0, COURSE_PREVIEW_CHARS),
      truncated: textCheck.text.length > COURSE_PREVIEW_CHARS,
    };
  } catch (error) {
    return {
      message:
        error instanceof Error
          ? error.message
          : "Impossible d'extraire le texte de ce document.",
      ok: false,
      status: 400,
    };
  }
}

export async function generateUserCourseQuiz(params: {
  courseText: string;
  modelId?: string | null;
  sourceFilename?: string | null;
  sourceKind: CourseSourceKind;
  subjectLabel?: string | null;
  tier: string;
  userId: string;
}): Promise<
  | {
      ok: true;
      quiz: QuizzlyUserQuizRow;
      synthese: QuizzlyUserSyntheseRow;
    }
  | { message: string; ok: false; status: number }
> {
  const textCheck = validateCourseText(params.courseText);
  if (!textCheck.ok) {
    return { message: textCheck.message, ok: false, status: 400 };
  }

  const quotaReservation = await reserveWeeklyTokenQuota({
    reserveTokens: 2048,
    tier: params.tier,
    userId: params.userId,
  });
  if (quotaReservation.response) {
    return {
      message:
        quotaReservation.response.status === 503
          ? "Impossible de vérifier votre quota hebdomadaire pour le moment."
          : "Votre quota hebdomadaire de tokens est atteint : aucun quiz n'a été généré.",
      ok: false,
      status: quotaReservation.response.status,
    };
  }

  const effectiveModelId = resolveTierCompatibleModelId(
    params.modelId || DEFAULT_CHAT_MODEL,
    params.tier
  );

  const systemPrompt = [
    "Tu es un enseignant expert qui crée des quiz de révision Quizzly en français.",
    "À partir du cours fourni, génère UNIQUEMENT un objet JSON valide sans Markdown ni texte autour :",
    '{ "title": "...", "questions": [{ "id": "q1", "type": "single_choice"|"multiple_choice", "prompt": "...", "options": ["A","B","C","D"], "correctAnswers": [0], "explanation": "..." }], "synthese": { "summary": "...", "keyPoints": ["..."], "commonMistakes": ["..."], "formulaOrRule": null, "mnemonic": null } }',
    "Règles strictes : 10 questions (exactement 4 options distinctes chacune, 1 à 2 questions multiple_choice avec 2 réponses correctes), tout fidèle au cours fourni.",
  ].join("\n");

  let result: Awaited<ReturnType<typeof generateText>>;
  try {
    result = await generateText({
      maxOutputTokens: 3200,
      model: getLanguageModel(effectiveModelId),
      prompt: `Cours à transformer en quiz + synthèse :\n\n${textCheck.text.slice(0, 24_000)}`,
      system: systemPrompt,
      temperature: 0.3,
    });
  } catch (err) {
    await quotaReservation.release();
    throw err;
  }

  const billable = resolveBillableTotal({
    inputTokens: result.usage?.inputTokens ?? 0,
    outputTokens: result.usage?.outputTokens ?? 0,
    reasoningTokens: 0,
    totalTokens: result.usage?.totalTokens ?? 0,
  });
  if (billable > 0) {
    await recordTokenUsage({
      chatMode: "chat",
      idempotencyKey: `quizzly-course:${params.userId}:${Date.now()}`,
      inputTokens: result.usage?.inputTokens ?? 0,
      model: effectiveModelId,
      outputTokens: result.usage?.outputTokens ?? 0,
      reservedTokens: quotaReservation.reservedTokens,
      totalTokens: billable,
      userId: params.userId,
    })
      .then(() => quotaReservation.markCommitted())
      .catch(() => undefined);
  } else {
    await quotaReservation.release();
  }

  // Extraction JSON tolérante aux blocs ```json ... ```
  const raw = result.text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return {
      message: "La génération du quiz a renvoyé un format invalide. Réessayez.",
      ok: false,
      status: 502,
    };
  }

  const parsed = generatedCoursePayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return {
      message: "Le quiz généré ne respecte pas le format pédagogique attendu.",
      ok: false,
      status: 502,
    };
  }

  const db = await dbReady();
  const [quiz] = await db
    .insert(quizzlyUserQuiz)
    .values({
      questions: parsed.data.questions as QuizzlyUserQuestion[],
      sourceFilename: params.sourceFilename?.slice(0, 250) ?? null,
      sourceKind: params.sourceKind,
      subjectLabel: (params.subjectLabel?.trim() || "Cours personnel").slice(
        0,
        80
      ),
      title: parsed.data.title,
      userId: params.userId,
    })
    .returning();

  const [synthese] = await db
    .insert(quizzlyUserSynthese)
    .values({
      commonMistakes: parsed.data.synthese.commonMistakes,
      formulaOrRule: parsed.data.synthese.formulaOrRule ?? null,
      keyPoints: parsed.data.synthese.keyPoints,
      mnemonic: parsed.data.synthese.mnemonic ?? null,
      quizId: quiz.id,
      summary: parsed.data.synthese.summary,
      title: parsed.data.title,
      userId: params.userId,
    })
    .returning();

  return { ok: true, quiz, synthese };
}

export async function listUserCourseQuizzes(userId: string) {
  const db = await dbReady();
  const quizzes = await db
    .select()
    .from(quizzlyUserQuiz)
    .where(eq(quizzlyUserQuiz.userId, userId))
    .orderBy(desc(quizzlyUserQuiz.createdAt))
    .limit(50);
  const syntheses = await db
    .select()
    .from(quizzlyUserSynthese)
    .where(eq(quizzlyUserSynthese.userId, userId))
    .orderBy(desc(quizzlyUserSynthese.createdAt))
    .limit(50);

  return { quizzes, syntheses };
}

export async function getUserCourseQuizWithSynthese(
  quizId: string,
  userId: string
) {
  const db = await dbReady();
  const [quiz] = await db
    .select()
    .from(quizzlyUserQuiz)
    .where(
      and(eq(quizzlyUserQuiz.id, quizId), eq(quizzlyUserQuiz.userId, userId))
    )
    .limit(1);
  if (!quiz) {
    return null;
  }
  const [synthese] = await db
    .select()
    .from(quizzlyUserSynthese)
    .where(eq(quizzlyUserSynthese.quizId, quiz.id))
    .limit(1);
  return { quiz, synthese: synthese ?? null };
}

/**
 * Correction et attribution serveur anti-triche : 0 XP avant validation,
 * toutes les récompenses calculées exclusivement par `lib/quizzly/rules.ts`
 * dans une transaction atomique verrouillée (`FOR UPDATE`), avec mise à jour
 * de la série, des quêtes, de la ligue, de l'historique et des succès.
 */
export async function submitUserCourseQuiz(params: {
  answers: Record<string, number[]>;
  now?: Date;
  quizId: string;
  userId: string;
}) {
  const maintenant = params.now ?? new Date();
  const aujourdhui = jourParis(maintenant);
  const semaine = semaineIso(aujourdhui);

  // Garantir la création préalable du profil et du siège de ligue, même si
  // l'élève arrive directement par `/quizzly/cours` sans passer par `/quizzly`.
  await assurerProfil(params.userId);
  await assurerSiege(params.userId, maintenant);

  const db = await dbReady();
  const txResult = await db.transaction(async (tx) => {
    const [profil] = await tx
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, params.userId))
      .for("update")
      .limit(1);
    if (!profil) {
      throw new Error("Profil Quizzly absent.");
    }

    const [quiz] = await tx
      .select()
      .from(quizzlyUserQuiz)
      .where(
        and(
          eq(quizzlyUserQuiz.id, params.quizId),
          eq(quizzlyUserQuiz.userId, params.userId)
        )
      )
      .for("update")
      .limit(1);

    if (!quiz) {
      return null;
    }

    let correctCount = 0;
    const corrections = quiz.questions.map((q) => {
      const given = [...new Set(params.answers[q.id] ?? [])]
        .filter((idx) => idx >= 0 && idx < q.options.length)
        .sort((a, b) => a - b);
      const expected = [...new Set(q.correctAnswers)].sort((a, b) => a - b);
      const isCorrect =
        given.length === expected.length &&
        given.every((val, idx) => val === expected[idx]);
      if (isCorrect) {
        correctCount += 1;
      }
      return {
        correct: isCorrect,
        expectedIndexes: expected,
        explanation: q.explanation,
        givenIndexes: given,
        questionId: q.id,
      };
    });

    const totalCount = quiz.questions.length;
    const baseRewards = recompensesPremiereValidationNormalisee(
      correctCount,
      totalCount
    );
    const passed = baseRewards.gems > 0 || baseRewards.scaledScore >= 8;
    const firstValidation = passed && !quiz.validatedAt;

    const xpGained = firstValidation
      ? xpAvecBooster(
          baseRewards.xp,
          boosterActif(profil.xpBoostUntil, maintenant)
        )
      : 0;
    const gemsGained = firstValidation ? baseRewards.gems : 0;

    const serie = serieApresTentative(
      {
        streakCount: profil.streakCount,
        streakFreezes: profil.streakFreezes,
        streakLastDay: profil.streakLastDay,
      },
      aujourdhui
    );
    const gemsTotal =
      gemsGained +
      bonusGemmesProgression({
        newStreak: serie.streakCount,
        newXp: profil.xp + xpGained,
        oldStreak: profil.streakCount,
        oldXp: profil.xp,
      });

    await tx
      .update(quizzlyProfile)
      .set({
        gems: profil.gems + gemsTotal,
        streakBest: recordSerie(serie.streakCount, profil.streakBest),
        streakCount: serie.streakCount,
        streakFreezes: serie.streakFreezes,
        streakLastDay: serie.streakLastDay,
        updatedAt: maintenant,
        xp: profil.xp + xpGained,
      })
      .where(eq(quizzlyProfile.userId, params.userId));

    await ajouterXpSemaineDansTx(tx, params.userId, semaine, xpGained);

    await tx
      .update(quizzlyUserQuiz)
      .set({
        bestScore: Math.max(quiz.bestScore, correctCount),
        updatedAt: maintenant,
        ...(firstValidation ? { validatedAt: maintenant } : {}),
      })
      .where(eq(quizzlyUserQuiz.id, quiz.id));

    await tx.insert(quizzlyQuizAttempt).values({
      answers: quiz.questions.map((q) => ({
        questionId: q.id,
        selectedIndexes: [...new Set(params.answers[q.id] ?? [])].sort(
          (a, b) => a - b
        ),
      })),
      completedAt: maintenant,
      correctCount,
      gemsAwarded: gemsGained,
      mode: "standard",
      quizId: `user-quiz:${quiz.id}`,
      quizKind: "user_course",
      startedAt: maintenant,
      status: "completed",
      subjectId:
        quiz.subjectLabel
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40) || "cours-personnel",
      subjectLabel: quiz.subjectLabel,
      title: quiz.title,
      totalCount: Math.max(1, totalCount),
      updatedAt: maintenant,
      userId: params.userId,
      xpAwarded: xpGained,
    });

    const actives = await quetesDuMoment(maintenant);
    const scaledForPerfect = totalCount > 0 && correctCount === totalCount;
    const mouvements = mouvementsQuetes(actives, aujourdhui, semaine, {
      bonnesReponses: baseRewards.scaledScore,
      firstPass: firstValidation,
      nouveauJour: profil.streakLastDay !== aujourdhui,
      parfait: scaledForPerfect,
      serie: serie.streakCount,
    });

    await appliquerMouvementsQuetes(tx, params.userId, mouvements);

    return {
      correctCount,
      corrections,
      firstValidation,
      gemsGained: gemsTotal,
      passed,
      quiz,
      scaledScore: baseRewards.scaledScore,
      streakCount: serie.streakCount,
      streakExtended: serie.streakCount > profil.streakCount,
      streakFreezeUsed: serie.streakFreezes < profil.streakFreezes,
      totalCount,
      xpGained,
    };
  });

  if (!txResult) {
    return null;
  }

  const { quiz: loadedQuiz, ...publicResult } = txResult;

  let newAchievements: SuccesDebloque[] = [];
  try {
    newAchievements = await attribuerSucces(params.userId);
  } catch (error) {
    console.error("submitUserCourseQuiz attribuerSucces", error);
  }

  const wrongCards = publicResult.corrections
    .filter((c) => !c.correct)
    .map((c) => {
      const q = loadedQuiz.questions.find((item) => item.id === c.questionId);
      return {
        answer: c.expectedIndexes
          .map((i) => q?.options[i])
          .filter(Boolean)
          .join(" / "),
        explanation: c.explanation,
        question: q?.prompt ?? "",
        questionId: c.questionId,
      };
    })
    .filter((m) => m.question && m.answer);

  if (wrongCards.length > 0) {
    await enregistrerCartesErreursQuiz({
      mistakes: wrongCards,
      quizId: `user-quiz:${loadedQuiz.id}`,
      subjectId: "cours-personnel",
      subjectLabel: loadedQuiz.subjectLabel,
      title: loadedQuiz.title,
      userId: params.userId,
    }).catch(() => undefined);
  }

  return {
    ...publicResult,
    newAchievements,
  };
}

/** Suppression RGPD complète du quiz, de sa synthèse et des révisions SRS liées. */
export async function deleteUserCourseQuiz(
  quizId: string,
  userId: string
): Promise<boolean> {
  const db = await dbReady();
  const [synthese] = await db
    .select({ id: quizzlyUserSynthese.id })
    .from(quizzlyUserSynthese)
    .where(
      and(
        eq(quizzlyUserSynthese.quizId, quizId),
        eq(quizzlyUserSynthese.userId, userId)
      )
    )
    .limit(1);

  if (synthese) {
    await db
      .delete(quizzlyCardReview)
      .where(
        and(
          eq(quizzlyCardReview.userId, userId),
          like(quizzlyCardReview.cardId, `user-syn:${synthese.id}:%`)
        )
      );
  }

  const deleted = await db
    .delete(quizzlyUserQuiz)
    .where(
      and(eq(quizzlyUserQuiz.id, quizId), eq(quizzlyUserQuiz.userId, userId))
    )
    .returning({ id: quizzlyUserQuiz.id });
  return deleted.length > 0;
}
