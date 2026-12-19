import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { OTP_CHALLENGE_COOKIE } from "@/lib/auth/otp-challenge";
import { verifyRegisterUser } from "@/lib/auth/server-auth";
import { setMaiSessionToken } from "@/lib/auth/session";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import {
  authActionFailureResponse,
  isSameOriginRequest,
  readAuthJsonBody,
} from "@/lib/site/auth-http";

const verifyRegisterSchema = z.object({
  code: z.string().trim().min(4).max(16),
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
  username: z.string().trim().min(2).max(32),
});

export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return errorResponse("invalid_request", {
      message: "Origine de la requête refusée.",
    });
  }

  const parsed = await readAuthJsonBody(request, verifyRegisterSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "verify_register",
    identifier: parsed.data.email,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message: "Trop de tentatives. Réessayez plus tard.",
    });
  }

  try {
    const result = await verifyRegisterUser({
      code: parsed.data.code,
      email: parsed.data.email,
      ip,
      password: parsed.data.password,
      userAgent: request.headers.get("user-agent") || "",
      username: parsed.data.username,
    });

    if (!result.success) {
      return authActionFailureResponse(result);
    }

    if (result.token) {
      await setMaiSessionToken(result.token);
    }

    const response = NextResponse.json(
      {
        status: "authenticated",
        success: true,
        tier: result.tier || "Free",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    response.cookies.delete(OTP_CHALLENGE_COOKIE);
    return response;
  } catch (error) {
    logError("POST /api/site/v1/auth/verify-register", error);
    return errorResponse("service_unavailable", {
      message: "Impossible de finaliser l'inscription pour le moment.",
    });
  }
}
