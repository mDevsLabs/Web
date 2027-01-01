import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { origineConfiance } from "@/lib/quizzly/http";
import { importerDonneesQuizzly } from "@/lib/quizzly/rgpd-queries";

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
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.IMPORT_OR_WEBHOOK,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;
    if (!body) {
      return errorResponse("invalid_request", {
        message: "Fichier JSON invalide.",
      });
    }
    const resume = await importerDonneesQuizzly(session.userId, body);
    return NextResponse.json(
      { ok: true, ...resume },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    console.error("POST /api/quizzly/rgpd/import", error);
    return errorResponse("database_error");
  }
}
