import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { verifyRegisterUser } from "@/lib/auth/server-auth";
import { getClientIp } from "@/lib/net/client-ip";
import { checkAuthRateLimit } from "@/lib/ratelimit";

const verifyRegisterSchema = z.object({
  code: z.string().trim().min(4).max(16),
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

  const parsed = verifyRegisterSchema.safeParse(json);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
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
      userAgent: request.headers.get("user-agent") || "mAI-Code",
      username: parsed.data.username,
    });

    if (!result.success) {
      const code =
        result.code === "service_unavailable"
          ? "service_unavailable"
          : result.code === "invalid_code"
            ? "invalid_credentials"
            : "invalid_request";
      return errorResponse(code, {
        message: result.error || "Code invalide ou expiré.",
      });
    }

    if (!result.token) {
      return errorResponse("internal_error", {
        message: "Impossible de finaliser la création de session mAI.",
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
    if ((error as { code?: string })?.code === "23505") {
      return errorResponse("conflict", {
        message: "Impossible de créer le compte avec ces informations.",
      });
    }
    logError("POST /api/code/auth/verify-register", error);
    return errorResponse("service_unavailable", {
      message: "Erreur lors de la validation de l'inscription.",
    });
  }
}
