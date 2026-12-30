import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { isStrictSixDigitCode } from "@/lib/auth/code-input";
import { verifyVerificationCode } from "@/lib/auth/verification";
import {
  finalizeVerificationSession,
  resolveActiveVerificationChallenge,
} from "@/lib/auth/verification-challenge";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const verifyEmailCodeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .refine((value) => isStrictSixDigitCode(value), {
        message: "Le code de vérification doit contenir exactement 6 chiffres.",
      }),
  })
  .strict();

/**
 * POST /api/auth/verification/email/verify
 * Valide un code OTP 6 chiffres reçu par e-mail dans le cadre d'un challenge
 * d'étape 2 valide (y compris lorsque l'utilisateur a basculé depuis TOTP via
 * « Autres méthodes de connexion »).
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const challenge = await resolveActiveVerificationChallenge();
  if (!challenge) {
    return errorResponse("invalid_credentials", {
      message: "Code de vérification invalide ou expiré.",
      status: 401,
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

  const parsed = verifyEmailCodeSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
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
        message: "Code invalide ou expiré.",
        status: 401,
      });
    }

    const finalized = await finalizeVerificationSession({
      challenge,
      ip,
      userAgent: request.headers.get("user-agent") || "",
    });
    if (!finalized.ok) {
      return errorResponse(finalized.code, {
        message: finalized.message,
        status: finalized.status,
      });
    }

    return NextResponse.json(
      {
        ...(finalized.returnTo ? { returnTo: finalized.returnTo } : {}),
        status: "authenticated",
        success: true,
        tier: finalized.tier,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/auth/verification/email/verify", error);
    return errorResponse("service_unavailable", {
      message: "Impossible de vérifier le code pour le moment.",
    });
  }
}
