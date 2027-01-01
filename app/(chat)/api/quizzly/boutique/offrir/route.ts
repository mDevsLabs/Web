import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { lireNomAffiche } from "@/lib/quizzly/display-name";
import { origineConfiance } from "@/lib/quizzly/http";
import { offrirArticleAmi } from "@/lib/quizzly/social-queries";

const giftSchema = z
  .object({
    itemId: z.string().trim().min(1).max(64),
    message: z.string().trim().max(240).optional(),
    toUserId: z.string().trim().min(1).max(120),
  })
  .strict();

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
    BODY_LIMITS.SIMPLE_ACTION,
    {
      fallbackOnInvalidJson: null,
    }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;
  const parsed = giftSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const nom = await lireNomAffiche(session.user, session.userId);
  const res = await offrirArticleAmi({
    fromUserId: session.userId,
    itemId: parsed.data.itemId,
    message: parsed.data.message,
    senderName: nom.displayName,
    toUserId: parsed.data.toUserId,
  });

  if (!res.ok) {
    return errorResponse("invalid_request", { message: res.message });
  }
  return NextResponse.json(res, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
