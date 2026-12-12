import "server-only";

import { generateText } from "ai";
import { and, desc, eq, like, sql } from "drizzle-orm";
import { extractDocument } from "@/lib/agent/tools/internal/extract";
import { resolveBillableTotal } from "@/lib/agent/usage";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import {
  getLanguageModel,
  resolveTierCompatibleModelId,
} from "@/lib/ai/providers";
import { enforceWeeklyTokenQuota } from "@/lib/chat/auth";
import { recordTokenUsage } from "@/lib/db/queries";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type QuizzlyUserQuestion,
  type QuizzlyUserQuizRow,
  type QuizzlyUserSyntheseRow,
  quizzlyCardReview,
  quizzlyProfile,
  quizzlyUserQuiz,
  quizzlyUserSynthese,
} from "@/lib/db/schema";
import {
  COURSE_PREVIEW_CHARS,
  type CourseSourceKind,
  generatedCoursePayloadSchema,
  MAX_COURSE_TEXT_CHARS,
  validateCourseText,
  validateCourseUploadBounds,
} from "@/lib/quizzly/import-course-pure";
import { quizReussi, recompensesPremiereValidation } from "@/lib/quizzly/rules";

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

  const quotaBlocked = await enforceWeeklyTokenQuota({
    tier: params.tier,
    userId: params.userId,
  });
  if (quotaBlocked) {
    return {
      message:
        "Votre quota hebdomadaire de tokens est atteint : aucun quiz n'a été généré.",
      ok: false,
      status: 429,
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

  const result = await generateText({
    maxOutputTokens: 3200,
    model: getLanguageModel(effectiveModelId),
    prompt: `Cours à transformer en quiz + synthèse :\n\n${textCheck.text.slice(0, 24_000)}`,
    system: systemPrompt,
    temperature: 0.3,
  });

  const billable = resolveBillableTotal({
    inputTokens: result.usage?.inputTokens ?? 0,
    outputTokens: result.usage?.outputTokens ?? 0,
    reasoningTokens: 0,
    totalTokens: result.usage?.totalTokens ?? 0,
  });
  await recordTokenUsage({
    chatMode: "chat",
    idempotencyKey: `quizzly-course:${params.userId}:${Date.now()}`,
    inputTokens: result.usage?.inputTokens ?? 0,
    model: effectiveModelId,
    outputTokens: result.usage?.outputTokens ?? 0,
    totalTokens: billable,
    userId: params.userId,
  }).catch(() => undefined);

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
 * toutes les récompenses calculées exclusivement par `lib/quizzly/rules.ts`.
 */
export async function submitUserCourseQuiz(params: {
  answers: Record<string, number[]>;
  quizId: string;
  userId: string;
}) {
  const db = await dbReady();
  const [quiz] = await db
    .select()
    .from(quizzlyUserQuiz)
    .where(
      and(
        eq(quizzlyUserQuiz.id, params.quizId),
        eq(quizzlyUserQuiz.userId, params.userId)
      )
    )
    .limit(1);

  if (!quiz) {
    return null;
  }

  let correctCount = 0;
  const corrections = quiz.questions.map((q) => {
    const given = [...new Set(params.answers[q.id] ?? [])].sort(
      (a, b) => a - b
    );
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

  // Seuil normalisé sur 10 questions via `quizReussi` (`lib/quizzly/rules.ts`).
  const scaledScore =
    quiz.questions.length > 0
      ? Math.round((correctCount / quiz.questions.length) * 10)
      : 0;
  const passed = quizReussi(scaledScore);
  const firstValidation = passed && !quiz.validatedAt;

  let xpGained = 0;
  let gemsGained = 0;

  if (firstValidation) {
    const rewards = recompensesPremiereValidation(correctCount);
    xpGained = rewards.xp;
    gemsGained = rewards.gems;

    await db
      .update(quizzlyProfile)
      .set({
        gems: sql`${quizzlyProfile.gems} + ${gemsGained}`,
        updatedAt: new Date(),
        xp: sql`${quizzlyProfile.xp} + ${xpGained}`,
      })
      .where(eq(quizzlyProfile.userId, params.userId));
  }

  await db
    .update(quizzlyUserQuiz)
    .set({
      bestScore: Math.max(quiz.bestScore, correctCount),
      updatedAt: new Date(),
      ...(firstValidation ? { validatedAt: new Date() } : {}),
    })
    .where(eq(quizzlyUserQuiz.id, quiz.id));

  return {
    correctCount,
    corrections,
    firstValidation,
    gemsGained,
    passed,
    totalCount: quiz.questions.length,
    xpGained,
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
