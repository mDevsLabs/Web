import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { verifyTotpChallengeToken } from "@/lib/auth/otp-challenge";
import { generateVerificationCode } from "@/lib/auth/verification";
import {
  acquireVerificationEmailCooldown,
  VERIFICATION_EMAIL_COOLDOWN_SECONDS,
} from "@/lib/auth/verification-challenge";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import { maskEmail, sendVerificationEmail } from "@/lib/site/email";

const sendEmailSchema = z.object({
  totpChallengeToken: z.string().trim().min(10).max(4096),
});

/**
 * POST /api/code/auth/verification/email/send
 * Envoie un code OTP à 6 chiffres par e-mail depuis le menu « Autres méthodes
 * de connexion » du CLI / TUI lorsque la 2FA TOTP est active.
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

  const parsed = sendEmailSchema.safeParse(json);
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
        email: challenge.email,
        emailMasked: maskEmail(challenge.email),
        ok: true,
        retryAfterSeconds: VERIFICATION_EMAIL_COOLDOWN_SECONDS,
        sent: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/verification/email/send", error);
    return errorResponse("service_unavailable", {
      message: "Impossible d'envoyer le code par e-mail pour le moment.",
    });
  }
}
