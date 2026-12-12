import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { loginUser } from "@/lib/auth/server-auth";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const loginSchema = z
  .object({
    email: z.string().trim().min(1).max(254).optional(),
    identifier: z.string().trim().min(1).max(254).optional(),
    password: z.string().min(1).max(128),
  })
  .refine((data) => Boolean(data.identifier || data.email), {
    message: "L'identifiant ou l'adresse e-mail est requis.",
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

  const parsed = loginSchema.safeParse(json);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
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
      userAgent: request.headers.get("user-agent") || "mAI-Code",
    });

    if (!result.success) {
      const code =
        result.code === "service_unavailable"
          ? "service_unavailable"
          : "invalid_credentials";
      return errorResponse(code, {
        message: result.error || "Identifiants invalides.",
      });
    }

    if (result.status === "totp_required" && result.totpChallengeToken) {
      return NextResponse.json(
        {
          email: result.email || identifier,
          ok: true,
          status: "totp_required",
          totpChallengeToken: result.totpChallengeToken,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (result.token) {
      return NextResponse.json(
        {
          ok: true,
          status: "authenticated",
          tier: result.tier || "Free",
          token: result.token,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        ...(result.challengeToken
          ? { challengeToken: result.challengeToken }
          : {}),
        email: result.email || identifier,
        ok: true,
        status: result.status || "verification_required",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/auth/login", error);
    return errorResponse("service_unavailable", {
      message: "Impossible d'initialiser la connexion mAI pour le moment.",
    });
  }
}
