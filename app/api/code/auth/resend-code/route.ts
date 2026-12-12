import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { resendVerificationCodeUser } from "@/lib/auth/server-auth";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const resendSchema = z.object({
  action: z.enum(["login", "register"]),
  challengeToken: z.string().trim().min(10).max(4096).optional(),
  email: z.string().trim().min(3).max(254),
});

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

  const parsed = resendSchema.safeParse(json);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "resend_code",
    identifier: parsed.data.email,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message: "Trop de renvois. Veuillez patienter avant de réessayer.",
    });
  }

  try {
    const result = await resendVerificationCodeUser({
      action: parsed.data.action,
      challengeToken: parsed.data.challengeToken,
      email: parsed.data.email,
    });

    if (!result.success) {
      const code =
        result.code === "rate_limited" || result.code === "too_many_attempts"
          ? "rate_limited"
          : result.code === "access_denied"
            ? "access_denied"
            : result.code === "service_unavailable"
              ? "service_unavailable"
              : "invalid_request";
      return errorResponse(code, {
        message: result.error || "Impossible de renvoyer le code.",
      });
    }

    return NextResponse.json(
      { ok: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/resend-code", error);
    return errorResponse("service_unavailable", {
      message: "Erreur lors du renvoi du code OTP.",
    });
  }
}
