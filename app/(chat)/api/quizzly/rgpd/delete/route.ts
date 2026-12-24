import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { origineConfiance } from "@/lib/quizzly/http";
import { supprimerDonneesQuizzly } from "@/lib/quizzly/rgpd-queries";

const deleteSchema = z
  .object({
    confirmation: z.literal("SUPPRIMER QUIZZLY"),
  })
  .strict();

export async function DELETE(request: Request) {
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
    });
  }
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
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
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message:
          "Tape exactement SUPPRIMER QUIZZLY pour confirmer l'effacement.",
      });
    }
    await supprimerDonneesQuizzly(session.userId);
    return NextResponse.json(
      { deleted: true },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("DELETE /api/quizzly/rgpd/delete", error);
    return errorResponse("database_error");
  }
}
