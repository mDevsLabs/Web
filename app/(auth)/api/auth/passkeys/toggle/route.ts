import { NextResponse } from "next/server";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { hasLocalPassword } from "@/lib/auth/oauth/repository";
import { setUserPasskeysEnabled } from "@/lib/auth/passkey/store";
import { passkeyToggleSchema } from "@/lib/auth/passkey/validation";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { verifyUserPasswordById } from "@/lib/auth/server-auth";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * POST /api/auth/passkeys/toggle
 * Active ou désactive le système de clés d'accès après vérification obligatoire
 * du mot de passe actuel.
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
    action: "passkey_manage",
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

  const parsed = passkeyToggleSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  try {
    const hasPassword = await hasLocalPassword(session.userId);
    if (!hasPassword) {
      return errorResponse("access_denied", {
        message:
          "Définissez d'abord un mot de passe local dans la section « Sécurité & Mot de passe » avant de gérer les clés d'accès.",
        status: 403,
      });
    }

    const validPassword = await verifyUserPasswordById(
      session.userId,
      parsed.data.password
    );
    if (!validPassword) {
      return errorResponse("access_denied", {
        message: "Mot de passe actuel incorrect.",
        status: 403,
      });
    }

    const updated = await setUserPasskeysEnabled(
      session.userId,
      parsed.data.enabled
    );
    return NextResponse.json(updated, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("POST /api/auth/passkeys/toggle", error);
    return errorResponse("internal_error", {
      message: "Impossible de mettre à jour le réglage des clés d'accès.",
    });
  }
}
