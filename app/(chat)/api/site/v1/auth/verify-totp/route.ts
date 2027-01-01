import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { applyLastLoginMethodCookie } from "@/lib/auth/oauth/last-method.server";
import {
  TOTP_CHALLENGE_COOKIE,
  verifyTotpChallengeToken,
} from "@/lib/auth/otp-challenge";
import { completeTotpLoginSession } from "@/lib/auth/server-auth";
import { setMaiSessionToken } from "@/lib/auth/session";
import { verifyUserTotpOrBackupCode } from "@/lib/auth/totp";
import { BACKUP_CODE_MAX_INPUT_LENGTH } from "@/lib/auth/totp/recovery-codes";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { isSameOriginRequest, readAuthJsonBody } from "@/lib/site/auth-http";

const verifyTotpSchema = z.object({
  code: z.string().trim().min(6).max(BACKUP_CODE_MAX_INPUT_LENGTH),
});

const GENERIC_TOTP_ERROR = "Code de vérification TOTP invalide ou expiré.";

/**
 * Finalise une connexion 2FA TOTP depuis `/api/site/v1/auth/*` :
 * lit le challenge signé dans le cookie httpOnly `TOTP_CHALLENGE_COOKIE`,
 * vérifie le code TOTP (ou de secours), puis pose le cookie de session mAI.
 */
export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return errorResponse("invalid_request", {
      message: "Origine de la requête refusée.",
    });
  }

  const parsed = await readAuthJsonBody(request, verifyTotpSchema, 2048);
  if (!parsed.ok) {
    return parsed.response;
  }

  const rawChallenge = request.cookies.get(TOTP_CHALLENGE_COOKIE)?.value ?? "";
  if (!rawChallenge) {
    return errorResponse("invalid_credentials", {
      message: GENERIC_TOTP_ERROR,
    });
  }

  const challenge = await verifyTotpChallengeToken(rawChallenge);
  if (!challenge) {
    const expired = NextResponse.json(
      {
        code: "invalid_credentials",
        message: GENERIC_TOTP_ERROR,
      },
      { headers: { "Cache-Control": "no-store" }, status: 401 }
    );
    expired.cookies.delete(TOTP_CHALLENGE_COOKIE);
    return expired;
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "verify_totp",
    identifier: challenge.userId,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message: "Trop de tentatives de vérification 2FA. Réessayez plus tard.",
    });
  }

  try {
    const verification = await verifyUserTotpOrBackupCode({
      code: parsed.data.code,
      requireVerified: true,
      userId: challenge.userId,
    });
    if (!verification.valid) {
      console.info(
        "[totp] Échec de vérification /api/site/v1/auth/verify-totp",
        {
          reason: verification.reason ?? "unknown",
          userId: challenge.userId,
        }
      );
      if (
        verification.reason === "decrypt_failed" ||
        verification.reason === "vault_unconfigured"
      ) {
        return errorResponse("service_unavailable", {
          message:
            "Votre clé TOTP ne peut pas être vérifiée sur cette instance. Utilisez un code de récupération ou connectez-vous via e-mail puis ré-activez la 2FA.",
          status: 503,
        });
      }
      return errorResponse("invalid_credentials", {
        message: GENERIC_TOTP_ERROR,
      });
    }

    const sessionResult = await completeTotpLoginSession({
      ip,
      userAgent: request.headers.get("user-agent") || "mAI-Site",
      userId: challenge.userId,
    });
    if (!sessionResult.success || !sessionResult.token) {
      return errorResponse("invalid_credentials", {
        message: GENERIC_TOTP_ERROR,
      });
    }

    await setMaiSessionToken(sessionResult.token);

    const response = NextResponse.json(
      {
        status: "authenticated",
        success: true,
        tier: sessionResult.tier || "Free",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    response.cookies.delete(TOTP_CHALLENGE_COOKIE);
    applyLastLoginMethodCookie(response, "email");
    return response;
  } catch (error) {
    logError("POST /api/site/v1/auth/verify-totp", error);
    return errorResponse("service_unavailable", {
      message: "Impossible de valider le code 2FA pour le moment.",
    });
  }
}
