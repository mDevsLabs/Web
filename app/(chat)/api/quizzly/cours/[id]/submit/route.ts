import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireAuthenticatedTier } from "@/lib/auth/plan-guard";
import { submitUserCourseQuiz } from "@/lib/quizzly/user-quiz-queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const submitSchema = z
  .object({
    answers: z.record(z.string(), z.array(z.number().int().min(0).max(3))),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const guard = await requireAuthenticatedTier();
  if (!guard.ok) {
    return guard.response;
  }
  const { id } = await context.params;

  const bodyResult = await readBoundedBody(request, 16 * 1024);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message: "Réponses invalides.",
      status: 400,
    });
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", { message: "JSON invalide." });
  }
  const parsed = submitSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const result = await submitUserCourseQuiz({
    answers: parsed.data.answers,
    quizId: id,
    userId: guard.userId,
  });
  if (!result) {
    return errorResponse("not_found", {
      message: "Quiz personnel introuvable.",
      status: 404,
    });
  }

  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
