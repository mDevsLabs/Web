import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { verifyLoginUser } from "@/lib/auth/server-auth";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const verifyLoginSchema = z.object({
  code: z.string().trim().min(4).max(16),
  email: z.string().trim().min(1).max(254),
});

export async function POST(request: Request) {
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

  let json: unknown;
  try {
    json = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
    });
  }

  const parsed = verifyLoginSchema.safeParse(json);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "verify_login",
    identifier: parsed.data.email,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message: "Trop de tentatives. Veuillez réessayer plus tard.",
    });
  }

  try {
    const result = await verifyLoginUser({
      code: parsed.data.code,
      email: parsed.data.email,
      ip,
      userAgent: request.headers.get("user-agent") || "mAI-Code",
    });

    if (!result.success) {
      const code =
        result.code === "account_blocked"
          ? "access_denied"
          : result.code === "service_unavailable"
            ? "service_unavailable"
            : "invalid_credentials";
      return errorResponse(code, {
        message: result.error || "Code invalide ou expiré.",
      });
    }

    if (result.status === "totp_required" && result.totpChallengeToken) {
      return NextResponse.json(
        {
          email: result.email || parsed.data.email,
          ok: true,
          status: "totp_required",
          totpChallengeToken: result.totpChallengeToken,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!result.token) {
      return errorResponse("internal_error", {
        message: "Impossible d'émettre le jeton de session mAI.",
      });
    }

    return NextResponse.json(
      {
        ok: true,
        status: "authenticated",
        tier: result.tier || "Free",
        token: result.token,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/verify-login", error);
    return errorResponse("service_unavailable", {
      message: "Erreur lors de la vérification du code OTP.",
    });
  }
}
