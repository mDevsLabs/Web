import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { applyLastLoginMethodCookie } from "@/lib/auth/oauth/last-method.server";
import { OTP_CHALLENGE_COOKIE } from "@/lib/auth/otp-challenge";
import { verifyLoginUser } from "@/lib/auth/server-auth";
import { setMaiSessionToken } from "@/lib/auth/session";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import {
  authActionFailureResponse,
  isSameOriginRequest,
  readAuthJsonBody,
  setAuthChallengeCookies,
} from "@/lib/site/auth-http";

const verifyLoginSchema = z.object({
  code: z.string().trim().min(4).max(16),
  email: z.string().trim().min(1).max(254),
});

export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return errorResponse("invalid_request", {
      message: "Origine de la requête refusée.",
    });
  }

  const parsed = await readAuthJsonBody(request, verifyLoginSchema, 2048);
  if (!parsed.ok) {
    return parsed.response;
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
      userAgent: request.headers.get("user-agent") || "",
    });

    if (!result.success) {
      return authActionFailureResponse(result);
    }

    if (result.token) {
      await setMaiSessionToken(result.token);
    }

    const response = NextResponse.json(
      {
        ...(result.email ? { email: result.email } : {}),
        ...(result.status ? { status: result.status } : {}),
        ...(result.tier ? { tier: result.tier } : {}),
        success: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    setAuthChallengeCookies(response, result);
    if (result.token) {
      response.cookies.delete(OTP_CHALLENGE_COOKIE);
      applyLastLoginMethodCookie(response, "email");
    }
    return response;
  } catch (error) {
    logError("POST /api/site/v1/auth/verify-login", error);
    return errorResponse("service_unavailable", {
      message: "Service de vérification momentanément indisponible.",
    });
  }
}
