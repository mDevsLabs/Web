import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { applyLastLoginMethodCookie } from "@/lib/auth/oauth/last-method.server";
import { loginUser } from "@/lib/auth/server-auth";
import { setMaiSessionToken } from "@/lib/auth/session";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";
import {
  authActionFailureResponse,
  isSameOriginRequest,
  readAuthJsonBody,
  setAuthChallengeCookies,
} from "@/lib/site/auth-http";

const loginSchema = z
  .object({
    email: z.string().trim().min(1).max(254).optional(),
    identifier: z.string().trim().min(1).max(254).optional(),
    password: z.string().min(1).max(200),
  })
  .refine((data) => Boolean(data.identifier || data.email), {
    message: "L'identifiant ou l'adresse e-mail est requis.",
  });

export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return errorResponse("invalid_request", {
      message: "Origine de la requête refusée.",
    });
  }

  const parsed = await readAuthJsonBody(request, loginSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const identifier = (parsed.data.identifier ?? parsed.data.email ?? "").trim();
  const ip = getClientIp(request.headers);

  const rateCheck = await checkAuthRateLimit({
    action: "login",
    identifier,
    ip,
  });
  if (!rateCheck.allowed) {
    return errorResponse("rate_limited", {
      details: { retryAfterSeconds: rateCheck.retryAfterSeconds },
      headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
      message: "Trop de tentatives de connexion. Réessayez plus tard.",
    });
  }

  try {
    const result = await loginUser({
      identifier,
      ip,
      password: parsed.data.password,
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
      applyLastLoginMethodCookie(response, "email");
    }
    return response;
  } catch (error) {
    logError("POST /api/site/v1/auth/login", error);
    return errorResponse("service_unavailable", {
      message: "Service de connexion momentanément indisponible.",
    });
  }
}
