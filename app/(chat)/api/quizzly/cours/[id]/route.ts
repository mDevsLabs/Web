import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import {
  deleteUserCourseQuiz,
  getUserCourseQuizWithSynthese,
} from "@/lib/quizzly/user-quiz-queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return errorResponse("not_found", {
      message: "Quiz personnel introuvable.",
      status: 404,
    });
  }
  const found = await getUserCourseQuizWithSynthese(id, userId);
  if (!found) {
    return errorResponse("not_found", {
      message: "Quiz personnel introuvable.",
      status: 404,
    });
  }
  const publicQuestions = found.quiz.questions.map(
    ({ correctAnswers: _c, explanation: _e, ...rest }) => rest
  );
  return NextResponse.json(
    {
      quiz: { ...found.quiz, questions: publicQuestions },
      synthese: found.synthese,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return errorResponse("not_found", {
      message: "Quiz personnel introuvable.",
      status: 404,
    });
  }
  const deleted = await deleteUserCourseQuiz(id, userId);
  if (!deleted) {
    return errorResponse("not_found", {
      message: "Quiz personnel introuvable.",
      status: 404,
    });
  }
  return NextResponse.json(
    { deleted: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
