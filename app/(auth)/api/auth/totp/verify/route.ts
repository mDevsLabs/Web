import { NextResponse } from "next/server";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { verifyUserTotp } from "@/lib/auth/totp";
import { totpVerifyCodeSchema } from "@/lib/auth/totp/validation";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Confirme l'enrôlement TOTP en attente à l'aide d'un premier code à 6 chiffres
 * généré par l'application d'authentification de l'utilisateur.
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const session = await requireSensitiveUser();
  if (!session) {
    return unauthorizedResponse();
  }

  const limited = await enforceApiRateLimit({
    action: "totp_manage",
    request,
    userId: session.userId,
  });
  if (limited) {
    return limited;
  }

  const bodyResult = await readBoundedBody(request, 2048);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message:
        bodyResult.reason === "too_large"
          ? "Requête trop volumineuse."
          : "Impossible de lire la requête.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
    });
  }

  const parsed = totpVerifyCodeSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const valid = await verifyUserTotp({
    code: parsed.data.code,
    userId: session.userId,
  });
  if (!valid) {
    return errorResponse("invalid_credentials", {
      message: "Code de vérification invalide.",
      status: 400,
    });
  }

  return NextResponse.json(
    { verified: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
