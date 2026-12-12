import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { registerUser } from "@/lib/auth/server-auth";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const registerSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(128),
  username: z.string().trim().min(2).max(32),
});

export async function POST(request: Request) {
  const bodyResult = await readBoundedBody(request, 4096);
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

  const parsed = registerSchema.safeParse(json);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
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
      const code =
        result.code === "service_unavailable"
          ? "service_unavailable"
          : "invalid_request";
      return errorResponse(code, {
        message: result.error || "Impossible d'initialiser l'inscription.",
      });
    }

    return NextResponse.json(
      {
        ...(result.challengeToken
          ? { challengeToken: result.challengeToken }
          : {}),
        email: result.email || parsed.data.email,
        ok: true,
        status: result.status || "verification_required",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/register", error);
    return errorResponse("service_unavailable", {
      message: "Impossible d'effectuer l'inscription pour le moment.",
    });
  }
}
