import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import { MAX_COURSE_TEXT_CHARS } from "@/lib/quizzly/import-course-pure";
import {
  generateUserCourseQuiz,
  listUserCourseQuizzes,
} from "@/lib/quizzly/user-quiz-queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const generateSchema = z
  .object({
    courseText: z.string().min(120).max(MAX_COURSE_TEXT_CHARS),
    modelId: z.string().max(120).optional(),
    sourceFilename: z.string().max(255).optional(),
    sourceKind: z.enum(["pdf", "docx", "text"]).default("text"),
    subjectLabel: z.string().max(80).optional(),
  })
  .strict();

export async function GET() {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;
  const data = await listUserCourseQuizzes(userId);
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;
  const tier = guard.tier;

  const bodyResult = await readBoundedBody(request, 128 * 1024);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message: "Requête trop volumineuse ou illisible.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", { message: "JSON invalide." });
  }

  const parsed = generateSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const generated = await generateUserCourseQuiz({
    courseText: parsed.data.courseText,
    modelId: parsed.data.modelId ?? null,
    sourceFilename: parsed.data.sourceFilename ?? null,
    sourceKind: parsed.data.sourceKind,
    subjectLabel: parsed.data.subjectLabel ?? null,
    tier,
    userId,
  });

  if (!generated.ok) {
    return errorResponse(
      generated.status === 429 ? "quota_exceeded" : "invalid_request",
      { message: generated.message, status: generated.status }
    );
  }

  // Ne pas exposer les réponses correctes avant soumission.
  const publicQuestions = generated.quiz.questions.map(
    ({ correctAnswers: _c, explanation: _e, ...rest }) => rest
  );

  return NextResponse.json(
    {
      quiz: { ...generated.quiz, questions: publicQuestions },
      synthese: generated.synthese,
    },
    { headers: { "Cache-Control": "no-store" }, status: 201 }
  );
}
