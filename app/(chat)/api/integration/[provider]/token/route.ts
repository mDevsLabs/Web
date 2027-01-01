import { type NextRequest, NextResponse } from "next/server";
import {
  payloadTooLargeResponse,
  readBoundedBody,
} from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { connectIntegrationWithToken } from "@/lib/integrations/token-connection";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Connexion par jeton personnel.
 * La validation auprès du fournisseur, le chiffrement et le stockage sont
 * mutualisés dans `lib/integrations/token-connection.ts`.
 */
const MAX_BODY_BYTES = 8000;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  const refused = refuserMutationCrossOrigin(request);
  if (refused) {
    return refused;
  }
  const auth = await requireUser();
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour enregistrer un jeton.",
    });
  }

  const limited = await enforceApiRateLimit({
    action: "integration_token",
    request,
    userId: auth.userId,
  });
  if (limited) {
    return limited;
  }

  let body: { displayAlias?: unknown; fields?: unknown; token?: unknown };
  const lecture = await readBoundedBody(request, MAX_BODY_BYTES);
  if (!lecture.ok) {
    if (lecture.reason === "too_large") {
      return payloadTooLargeResponse("Jeton trop long.");
    }
    return errorResponse("invalid_request", {
      message: "Corps de requête illisible.",
    });
  }
  try {
    body = JSON.parse(lecture.text || "{}") as {
      displayAlias?: unknown;
      fields?: unknown;
      token?: unknown;
    };
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps de requête illisible.",
    });
  }

  const { provider } = await params;
  const token = typeof body.token === "string" ? body.token : "";
  const displayAlias =
    typeof body.displayAlias === "string" ? body.displayAlias : undefined;

  try {
    const result = await connectIntegrationWithToken({
      displayAlias,
      fields: body.fields,
      provider,
      token,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse(result.code, { message: result.message });
    }
    return NextResponse.json({
      accountLabel: result.accountLabel,
      success: true,
    });
  } catch (error) {
    logError(`POST /api/integration/${provider}/token`, error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer le jeton.",
    });
  }
}
