import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  demarrerSessionExamen,
  listerSessionsExamen,
} from "@/lib/quizzly/exam-queries";
import { origineConfiance } from "@/lib/quizzly/http";

const startSchema = z
  .object({
    durationSeconds: z.number().int().min(180).max(7200).optional(),
    examType: z.enum(["brevet_blanc", "bac_blanc", "catchup"]),
    questionCount: z.number().int().min(5).max(30).optional(),
    subjectIds: z.array(z.string().min(1).max(40)).max(20).optional(),
  })
  .strict();

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  const sessions = await listerSessionsExamen(session.userId);
  return NextResponse.json(
    { sessions },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(request: Request) {
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
    });
  }
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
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
  const parsed = startSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const started = await demarrerSessionExamen({
    ...parsed.data,
    userId: session.userId,
  });
  if ("ok" in started && !started.ok) {
    return errorResponse("invalid_request", { message: started.message });
  }
  return NextResponse.json(started, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
