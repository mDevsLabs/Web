import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import type { SrsGrade } from "@/lib/quizzly/srs";
import {
  getUserSrsQueue,
  recordUserSrsReview,
} from "@/lib/quizzly/srs-queries";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const reviewSchema = z
  .object({
    cardId: z.string().trim().min(3).max(160),
    grade: z.number().int().min(0).max(3),
  })
  .strict();

export async function GET(request: Request) {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;
  const url = new URL(request.url);
  const rawSource = url.searchParams.get("source");
  const sourceFilter =
    rawSource === "mistake" ||
    rawSource === "curriculum" ||
    rawSource === "user_import"
      ? rawSource
      : "all";
  const subjectFilter = url.searchParams.get("subject") ?? undefined;
  const data = await getUserSrsQueue(userId, {
    sourceFilter,
    subjectFilter,
  });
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

  const bodyResult = await readBoundedBody(request, 2048);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message: "Requête invalide.",
      status: 400,
    });
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", { message: "JSON invalide." });
  }
  const parsed = reviewSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const result = await recordUserSrsReview({
    cardId: parsed.data.cardId,
    grade: parsed.data.grade as SrsGrade,
    userId,
  });

  if (!result) {
    return errorResponse("not_found", {
      message: "Carte introuvable ou non autorisée.",
    });
  }

  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
