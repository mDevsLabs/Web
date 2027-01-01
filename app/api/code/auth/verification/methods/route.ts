import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { verifyTotpChallengeToken } from "@/lib/auth/otp-challenge";
import { getUserTotpStatus } from "@/lib/auth/totp";
import { maskEmail } from "@/lib/site/email";

const methodsSchema = z.object({
  totpChallengeToken: z.string().trim().min(10).max(4096),
});

/**
 * POST /api/code/auth/verification/methods
 * Retourne les méthodes de vérification d'étape 2 disponibles pour le CLI / TUI
 * à partir d'un jeton de défi TOTP signé issu de `/api/code/auth/login`.
 */
export async function POST(request: Request) {
  const bodyResult = await readBoundedBody(request, 8192);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message:
        bodyResult.reason === "too_large"
          ? "Requête trop volumineuse."
          : "Impossible de lire la requête.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let json: unknown;
  try {
    json = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
    });
  }

  const parsed = methodsSchema.safeParse(json);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const challenge = await verifyTotpChallengeToken(
    parsed.data.totpChallengeToken
  );
  if (!challenge) {
    return errorResponse("invalid_credentials", {
      message:
        "Session de vérification expirée. Veuillez recommencer la connexion.",
    });
  }

  try {
    const totpStatus = await getUserTotpStatus(challenge.userId).catch(() => ({
      backupCodesRemaining: 0,
      enrolled: false,
      recoveryCodesTotal: 10,
      secretReadable: true,
      vaultConfigured: false,
      verified: false,
      verifiedAt: null,
    }));

    const totpAvailable = Boolean(
      totpStatus.verified && totpStatus.secretReadable !== false
    );
    const recoveryRemaining = totpStatus.verified
      ? totpStatus.backupCodesRemaining
      : 0;

    return NextResponse.json(
      {
        email: challenge.email,
        emailMasked: maskEmail(challenge.email),
        methods: {
          browser: { available: true },
          emailOtp: { available: true },
          recoveryCode: {
            available: recoveryRemaining > 0,
            remainingCount: recoveryRemaining,
          },
          totp: {
            available: totpAvailable,
          },
        },
        ok: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/verification/methods", error);
    return errorResponse("service_unavailable", {
      message:
        "Impossible de charger les méthodes de vérification disponibles.",
    });
  }
}
