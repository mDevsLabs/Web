import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { generateVerificationCode } from "@/lib/auth/verification";
import {
  acquireVerificationEmailCooldown,
  resolveActiveVerificationChallenge,
  VERIFICATION_EMAIL_COOLDOWN_SECONDS,
} from "@/lib/auth/verification-challenge";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";
import { maskEmail, sendVerificationEmail } from "@/lib/site/email";

/**
 * POST /api/auth/verification/email/send
 * Envoie (ou renvoie) un code OTP à 6 chiffres par e-mail depuis le panneau
 * « Autres méthodes de connexion » d'une session de vérification authentifiée.
 */
export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const challenge = await resolveActiveVerificationChallenge();
  if (!challenge) {
    return errorResponse("invalid_credentials", {
      message:
        "Session de vérification expirée. Veuillez recommencer la connexion.",
      status: 401,
    });
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "resend_code",
    identifier: challenge.userId,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message:
        "Trop de demandes de code par e-mail. Veuillez patienter quelques minutes.",
    });
  }

  const cooldown = await acquireVerificationEmailCooldown({
    channel: "email_otp",
    userId: challenge.userId,
  });
  if (!cooldown.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: cooldown.retryAfterSeconds },
      headers: { "Retry-After": String(cooldown.retryAfterSeconds) },
      message: `Veuillez patienter ${cooldown.retryAfterSeconds} secondes avant de demander un nouveau code.`,
    });
  }

  try {
    const code = await generateVerificationCode(challenge.email, "login");
    await sendVerificationEmail(challenge.email, code, "login");
    return NextResponse.json(
      {
        emailMasked: maskEmail(challenge.email),
        retryAfterSeconds: VERIFICATION_EMAIL_COOLDOWN_SECONDS,
        sent: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/auth/verification/email/send", error);
    return errorResponse("service_unavailable", {
      message: "Impossible d'envoyer le code par e-mail pour le moment.",
    });
  }
}
