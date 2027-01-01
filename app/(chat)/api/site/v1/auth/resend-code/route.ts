import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { resendVerificationCodeUser } from "@/lib/auth/server-auth";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import {
  authActionFailureResponse,
  isSameOriginRequest,
  readAuthJsonBody,
  readOtpChallengeCookie,
} from "@/lib/site/auth-http";

const resendSchema = z.object({
  action: z.enum(["login", "register"]),
  email: z.string().trim().min(3).max(254),
});

export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return errorResponse("invalid_request", {
      message: "Origine de la requête refusée.",
    });
  }

  const parsed = await readAuthJsonBody(request, resendSchema);
  if (!parsed.ok) {
    return parsed.response;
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
      challengeToken: readOtpChallengeCookie(request),
      email: parsed.data.email,
    });

    if (!result.success) {
      return authActionFailureResponse(result);
    }

    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/site/v1/auth/resend-code", error);
    return errorResponse("service_unavailable", {
      message: "Erreur lors du renvoi du code OTP.",
    });
  }
}
