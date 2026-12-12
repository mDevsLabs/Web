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
import { disableUserTotp, verifyUserTotpOrBackupCode } from "@/lib/auth/totp";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const disableSchema = z
  .object({
    code: z.string().trim().min(6).max(32).optional(),
    password: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.code || data.password), {
    message:
      "Un code TOTP valide ou votre mot de passe actuel est requis pour désactiver la 2FA.",
  });

/**
 * Désactive définitivement la 2FA TOTP en supprimant la ligne `user_totp`
 * après vérification d'une session stricte et d'une preuve fraîche (mot de
 * passe actuel ou code TOTP/secours valide).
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

  const parsed = disableSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  let authorized = false;
  if (parsed.data.code) {
    const check = await verifyUserTotpOrBackupCode({
      code: parsed.data.code,
      requireVerified: true,
      userId: session.userId,
    });
    authorized = check.valid;
  }
  if (!authorized && parsed.data.password) {
    authorized = await verifyUserPasswordById(
      session.userId,
      parsed.data.password
    );
  }

  if (!authorized) {
    return errorResponse("access_denied", {
      message: "Vérification refusée : mot de passe ou code 2FA invalide.",
      status: 403,
    });
  }

  const disabled = await disableUserTotp(session.userId);
  return NextResponse.json(
    { disabled },
    { headers: { "Cache-Control": "no-store" } }
  );
}
