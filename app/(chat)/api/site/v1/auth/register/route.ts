import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { registerUser } from "@/lib/auth/server-auth";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import {
  authActionFailureResponse,
  isSameOriginRequest,
  readAuthJsonBody,
  setAuthChallengeCookies,
} from "@/lib/site/auth-http";

const registerSchema = z.object({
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

  const parsed = await readAuthJsonBody(request, registerSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const ip = getClientIp(request.headers);
  const rateCheck = await checkAuthRateLimit({
    action: "register",
    identifier: parsed.data.email,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message: "Trop de tentatives d'inscription. Réessayez plus tard.",
    });
  }

  try {
    const result = await registerUser({
      email: parsed.data.email,
      password: parsed.data.password,
      username: parsed.data.username,
    });

    if (!result.success) {
      return authActionFailureResponse(result);
    }

    const response = NextResponse.json(
      {
        email: result.email || parsed.data.email,
        status: result.status || "verification_required",
        success: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    setAuthChallengeCookies(response, result);
    return response;
  } catch (error) {
    logError("POST /api/site/v1/auth/register", error);
    return errorResponse("service_unavailable", {
      message: "Impossible d'effectuer l'inscription pour le moment.",
    });
  }
}
