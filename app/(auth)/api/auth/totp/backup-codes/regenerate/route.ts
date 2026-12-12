import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import {
  requireSensitiveUser,
  unauthorizedResponse,
} from "@/lib/auth/require-user";
import { verifyUserPasswordById } from "@/lib/auth/server-auth";
import { regenerateUserBackupCodes, verifyUserTotp } from "@/lib/auth/totp";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const regenerateSchema = z
  .object({
    code: z.string().trim().min(6).max(16).optional(),
    password: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.code || data.password), {
    message:
      "Un code TOTP valide ou votre mot de passe actuel est requis pour régénérer les codes de secours.",
  });

/**
 * Régénère le jeu de 8 codes de secours à usage unique (retournés une seule
 * fois) après contrôle d'une session stricte et d'un code TOTP ou mot de passe.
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

  const parsed = regenerateSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  let authorized = false;
  if (parsed.data.code) {
    authorized = await verifyUserTotp({
      code: parsed.data.code,
      requireVerified: true,
      userId: session.userId,
    });
  }
  if (!authorized && parsed.data.password) {
    authorized = await verifyUserPasswordById(
      session.userId,
      parsed.data.password
    );
  }

  if (!authorized) {
    return errorResponse("access_denied", {
      message:
        "Vérification refusée : code TOTP ou mot de passe actuel invalide.",
      status: 403,
    });
  }

  const backupCodes = await regenerateUserBackupCodes(session.userId);
  if (!backupCodes) {
    return errorResponse("invalid_request", {
      message:
        "La double authentification TOTP n'est pas activée sur ce compte.",
      status: 400,
    });
  }

  return NextResponse.json(
    { backupCodes },
    { headers: { "Cache-Control": "no-store" } }
  );
}
