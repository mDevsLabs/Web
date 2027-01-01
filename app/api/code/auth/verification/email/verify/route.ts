import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { isStrictSixDigitCode } from "@/lib/auth/code-input";
import { verifyTotpChallengeToken } from "@/lib/auth/otp-challenge";
import { completeTotpLoginSession } from "@/lib/auth/server-auth";
import { verifyVerificationCode } from "@/lib/auth/verification";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const verifyEmailSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s-]+/g, ""))
    .refine((value) => isStrictSixDigitCode(value), {
      message: "Le code de vérification doit contenir exactement 6 chiffres.",
    }),
  totpChallengeToken: z.string().trim().min(10).max(4096),
});

/**
 * POST /api/code/auth/verification/email/verify
 * Valide un code OTP 6 chiffres reçu par e-mail dans le cadre d'un défi TOTP
 * CLI (« Autres méthodes de connexion ») et délivre le jeton de session mAI.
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

  const parsed = verifyEmailSchema.safeParse(json);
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

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "verify_login",
    identifier: challenge.userId,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message:
        "Trop de tentatives de vérification. Veuillez réessayer dans quelques minutes.",
    });
  }

  try {
    const valid = await verifyVerificationCode(
      challenge.email,
      parsed.data.code,
      "login"
    );
    if (!valid) {
      return errorResponse("invalid_credentials", {
        message: "Code de vérification invalide ou expiré.",
      });
    }

    const sessionResult = await completeTotpLoginSession({
      ip,
      userAgent: request.headers.get("user-agent") || "mAI-Code",
      userId: challenge.userId,
    });
    if (!sessionResult.success || !sessionResult.token) {
      return errorResponse("invalid_credentials", {
        message: "Impossible de finaliser la session mAI.",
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
    logError("POST /api/code/auth/verification/email/verify", error);
    return errorResponse("service_unavailable", {
      message: "Impossible de vérifier le code par e-mail pour le moment.",
    });
  }
}
