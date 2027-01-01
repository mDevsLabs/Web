import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { verifyTotpChallengeToken } from "@/lib/auth/otp-challenge";
import { completeTotpLoginSession } from "@/lib/auth/server-auth";
import { verifyUserTotpOrBackupCode } from "@/lib/auth/totp";
import { BACKUP_CODE_MAX_INPUT_LENGTH } from "@/lib/auth/totp/recovery-codes";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const verifyTotpSchema = z.object({
  code: z.string().trim().min(6).max(BACKUP_CODE_MAX_INPUT_LENGTH),
  totpChallengeToken: z.string().trim().min(10).max(4096),
});

const GENERIC_TOTP_ERROR = "Code de vérification TOTP invalide ou expiré.";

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

  const parsed = verifyTotpSchema.safeParse(json);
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
      message: GENERIC_TOTP_ERROR,
    });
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
        "[totp] Échec de vérification CLI /api/code/auth/verify-totp",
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
            "Votre clé TOTP ne peut pas être vérifiée sur cette instance. Utilisez « Autres méthodes de connexion » (code par e-mail ou code de récupération).",
          status: 503,
        });
      }
      return errorResponse("invalid_credentials", {
        message: GENERIC_TOTP_ERROR,
      });
    }

    const sessionResult = await completeTotpLoginSession({
      ip,
      userAgent: request.headers.get("user-agent") || "mAI-Code",
      userId: challenge.userId,
    });
    if (!sessionResult.success || !sessionResult.token) {
      return errorResponse("invalid_credentials", {
        message: GENERIC_TOTP_ERROR,
      });
    }

    return NextResponse.json(
      {
        ok: true,
        status: "authenticated",
        tier: sessionResult.tier || "Free",
        token: sessionResult.token,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/verify-totp", error);
    return errorResponse("service_unavailable", {
      message: "Impossible de valider le code 2FA pour le moment.",
    });
  }
}
