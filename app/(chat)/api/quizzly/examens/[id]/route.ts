import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  lireSessionExamen,
  terminerSessionExamen,
} from "@/lib/quizzly/exam-queries";
import { origineConfiance } from "@/lib/quizzly/http";
import { answerSchema } from "@/lib/quizzly/schema";

const finishSchema = z
  .object({
    answers: z.array(answerSchema).max(30),
  })
  .strict();

type Contexte = { params: Promise<{ id: string }> };

export async function GET(_request: Request, contexte: Contexte) {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const { id } = await contexte.params;
  const exam = await lireSessionExamen(session.userId, id);
  if (!exam) {
    return errorResponse("not_found", { message: "Session introuvable." });
  }
  return NextResponse.json(exam, {
    headers: { "Cache-Control": "private, no-store" },
  });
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
  const { id } = await contexte.params;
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
  const parsed = finishSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }
  const result = await terminerSessionExamen({
    answers: parsed.data.answers,
    sessionId: id,
    userId: session.userId,
  });
  if (!result) {
    return errorResponse("not_found", { message: "Session introuvable." });
  }
  if (result.expired) {
    return NextResponse.json(
      {
        ...result,
        error: "La session d'examen a expiré.",
        message: "La session d'examen a expiré.",
      },
      { headers: { "Cache-Control": "private, no-store" }, status: 410 }
    );
  }
  return NextResponse.json(result, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
