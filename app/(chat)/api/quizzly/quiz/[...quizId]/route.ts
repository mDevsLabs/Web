import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { corrigerQuestion } from "@/lib/quizzly/grade";
import { origineConfiance } from "@/lib/quizzly/http";
import {
  analyserIdentifiantQuiz,
  obtenirIndex,
  obtenirQuiz,
  precedentQuiz,
} from "@/lib/quizzly/load";
import {
  lireSelectionMatiereProfil,
  ouvrirOuReprendreTentative,
  progressionPasse,
  soumettreQuiz,
  traiterReponseQuestion,
} from "@/lib/quizzly/queries";
import { answerSchema, versQuizPublic } from "@/lib/quizzly/schema";
import { matiereSuivie } from "@/lib/quizzly/subjects";

// Aucune option `preview` : la correction ne se dévoile qu'après
// `traiterReponseQuestion`, qui enregistre la tentative et débite un cœur en
// cas d'erreur. Un booléen fourni par le client ne doit jamais ouvrir un
// chemin de révélation gratuit (`expectedIndexes` compris).
const PLAY_MODES = ["standard", "training", "timed"] as const;

const corpsSchema = z.discriminatedUnion("phase", [
  z
    .object({
      answers: z.array(answerSchema).max(10).optional(),
      attemptId: z.string().uuid().optional(),
      matchingPairs: z.record(z.string(), z.string()).optional(),
      mode: z.enum(PLAY_MODES).optional(),
      phase: z.literal("reveal"),
      questionId: z.string().regex(/^q(?:[1-9]|10)$/),
      selectedIndexes: z
        .array(z.number().int().nonnegative().max(6))
        .max(6)
        .default([]),
      textAnswer: z.string().max(200).optional(),
    })
    .strict(),
  z
    .object({
      answers: z.array(answerSchema).max(10),
      attemptId: z.string().uuid().optional(),
      mode: z.enum(PLAY_MODES).optional(),
      phase: z.literal("finish"),
    })
    .strict(),
]);

type Contexte = { params: Promise<{ quizId: string[] }> };

function identifiant(segments: string[]): string {
  return segments.map((segment) => decodeURIComponent(segment)).join("/");
}

async function matiereEcartee(
  userId: string,
  _user: unknown,
  quizId: string
): Promise<boolean> {
  const analyse = analyserIdentifiantQuiz(quizId);
  if (!analyse) {
    return false;
  }
  const selection = await lireSelectionMatiereProfil(userId);
  return (
    analyse.year === selection.schoolYear &&
    !matiereSuivie(selection.subjects, analyse.matiereId)
  );
}

export async function GET(request: Request, contexte: Contexte) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const { quizId } = await contexte.params;
  const id = identifiant(quizId);
  const url = new URL(request.url);
  const rawMode = url.searchParams.get("mode");
  const mode =
    rawMode === "training" || rawMode === "timed" ? rawMode : "standard";
  try {
    const quiz = await obtenirQuiz(id);
    if (!quiz) {
      return errorResponse("not_found", { message: "Ce quiz n'existe pas." });
    }
    if (await matiereEcartee(session.userId, session.user, id)) {
      return errorResponse("access_denied", {
        message: "Cette matière n'est pas dans votre sélection.",
      });
    }
    const index = await obtenirIndex();
    const precedent = precedentQuiz(index, id);
    if (precedent) {
      const passes = await progressionPasse(session.userId);
      if (!passes.has(precedent)) {
        return errorResponse("access_denied", {
          message: "Ce quiz est encore verrouillé.",
        });
      }
    }
    const tentative = await ouvrirOuReprendreTentative({
      mode,
      quiz,
      userId: session.userId,
    });
    return Response.json(
      {
        ...versQuizPublic(quiz),
        attemptId: tentative.attemptId,
        mode: tentative.mode,
        resumeIndex: tentative.resumeIndex,
        revealedAnswers: tentative.revealedAnswers,
        savedAnswers: tentative.savedAnswers,
        startedAt: tentative.startedAt,
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  } catch (error) {
    console.error("GET /api/quizzly/quiz", error);
    return errorResponse("database_error");
  }
}

export async function POST(request: Request, contexte: Contexte) {
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
    });
  }
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const { quizId } = await contexte.params;
  const id = identifiant(quizId);
  const bodyResult = await readBoundedJsonBody(
    request,
    BODY_LIMITS.STANDARD_CRUD,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;
  const parsed = corpsSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }
  try {
    const quiz = await obtenirQuiz(id);
    if (!quiz) {
      return errorResponse("not_found", { message: "Ce quiz n'existe pas." });
    }
    if (await matiereEcartee(session.userId, session.user, id)) {
      return errorResponse("access_denied", {
        message: "Cette matière n'est pas dans votre sélection.",
      });
    }
    const index = await obtenirIndex();
    const precedent = precedentQuiz(index, id);
    if (precedent) {
      const passes = await progressionPasse(session.userId);
      if (!passes.has(precedent)) {
        return errorResponse("access_denied", {
          message: "Ce quiz est encore verrouillé.",
        });
      }
    }
    const corps = parsed.data;
    if (corps.phase === "reveal") {
      const question = quiz.questions.find(
        (entree) => entree.id === corps.questionId
      );
      if (!question) {
        return errorResponse("not_found", {
          message: "Cette question n'existe pas.",
        });
      }
      // La correction est calculée côté serveur, mais elle n'est renvoyée
      // qu'après le traitement de la réponse : le débit de cœur et la
      // tentative font partie du contrat, pas d'une option du client.
      const correction = corrigerQuestion(question, corps.selectedIndexes, {
        matchingPairs: corps.matchingPairs,
        textAnswer: corps.textAnswer,
      });
      const reponse = await traiterReponseQuestion({
        answers: corps.answers ?? [
          {
            ...(corps.matchingPairs
              ? { matchingPairs: corps.matchingPairs }
              : {}),
            questionId: corps.questionId,
            selectedIndexes: corps.selectedIndexes,
            ...(corps.textAnswer ? { textAnswer: corps.textAnswer } : {}),
          },
        ],
        attemptId: corps.attemptId,
        correct: correction.correct,
        correction: {
          correct: correction.correct,
          expectedIndexes: correction.expectedIndexes,
          ...(correction.expectedText
            ? { expectedText: correction.expectedText }
            : {}),
          explanation: correction.explanation,
          givenIndexes: correction.givenIndexes,
          ...(corps.textAnswer || corps.matchingPairs
            ? {
                givenValue: {
                  ...(corps.textAnswer ? { textAnswer: corps.textAnswer } : {}),
                  ...(corps.matchingPairs
                    ? { matchingPairs: corps.matchingPairs }
                    : {}),
                },
              }
            : {}),
        },
        mode: corps.mode,
        questionId: corps.questionId,
        quiz,
        userId: session.userId,
      });
      return Response.json(
        {
          ...correction,
          ...(reponse.alreadyRevealed
            ? {
                alreadyRevealed: true,
                ...(reponse.correct === undefined
                  ? {}
                  : { correct: reponse.correct }),
                ...(reponse.expectedIndexes
                  ? { expectedIndexes: reponse.expectedIndexes }
                  : {}),
                ...(reponse.expectedText
                  ? { expectedText: reponse.expectedText }
                  : {}),
                ...(reponse.explanation
                  ? { explanation: reponse.explanation }
                  : {}),
                ...(reponse.givenIndexes
                  ? { givenIndexes: reponse.givenIndexes }
                  : {}),
              }
            : {}),
          gameOver: reponse.gameOver,
          hearts: reponse.hearts,
        },
        {
          headers: { "Cache-Control": "private, no-store" },
        }
      );
    }
    const resultat = await soumettreQuiz(
      session.userId,
      index,
      quiz,
      corps.answers,
      corps.attemptId,
      corps.mode
    );
    if (!resultat.ok) {
      const message =
        resultat.code === "no_hearts"
          ? "Plus de cœurs. Ils reviennent avec le temps, ou depuis la boutique."
          : resultat.code === "subject"
            ? "Cette matière n'est pas dans votre sélection."
            : "Ce quiz est encore verrouillé.";
      return errorResponse(
        resultat.code === "no_hearts" ? "quota_exceeded" : "access_denied",
        { message }
      );
    }
    return Response.json(resultat.resultat, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("POST /api/quizzly/quiz", error);
    return errorResponse("database_error");
  }
}
