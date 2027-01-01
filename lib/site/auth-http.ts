import "server-only";

import type { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import {
  OTP_CHALLENGE_COOKIE,
  TOTP_CHALLENGE_COOKIE,
} from "@/lib/auth/otp-challenge";
import type { AuthActionResult } from "@/lib/auth/server-auth";
import { isProductionEnvironment } from "@/lib/constants";
import { origineConfiance } from "@/lib/security/origine-confiance-pure";

/**
 * Vérification stricte de même origine (schéma + hôte + port + `sec-fetch-site`).
 * Fail-closed si `Origin` est absent sans `sec-fetch-site: same-origin|none`.
 */
export function isSameOriginRequest(request: Request): boolean {
  return origineConfiance(request);
}

export async function readAuthJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = 4096
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const bodyResult = await readBoundedBody(request, maxBytes);
  if (!bodyResult.ok) {
    return {
      ok: false,
      response: errorResponse(
        bodyResult.reason === "too_large"
          ? "payload_too_large"
          : "invalid_request",
        {
          message:
            bodyResult.reason === "too_large"
              ? "Requête trop volumineuse."
              : "Impossible de lire la requête.",
          status: bodyResult.reason === "too_large" ? 413 : 400,
        }
      ),
    };
  }

  let json: unknown;
  try {
    json = JSON.parse(bodyResult.text);
  } catch {
    return {
      ok: false,
      response: errorResponse("invalid_request", {
        message: "Corps JSON invalide.",
      }),
    };
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      response: errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      }),
    };
  }

  return { data: parsed.data, ok: true };
}

export function authActionFailureResponse(
  result: Extract<AuthActionResult, { success: false }>
): Response {
  const code =
    result.code === "service_unavailable"
      ? "service_unavailable"
      : result.code === "rate_limited" || result.code === "too_many_attempts"
        ? "rate_limited"
        : result.code === "account_blocked" || result.code === "access_denied"
          ? "access_denied"
          : result.code === "invalid_credentials" ||
              result.code === "invalid_code"
            ? "invalid_credentials"
            : "invalid_request";

  return errorResponse(code, {
    message: result.error,
  });
}

export function setAuthChallengeCookies(
  response: NextResponse,
  result: { challengeToken?: string; totpChallengeToken?: string }
): void {
  if (result.challengeToken) {
    response.cookies.set(OTP_CHALLENGE_COOKIE, result.challengeToken, {
      httpOnly: true,
      maxAge: 600,
      path: "/",
      sameSite: "lax",
      secure: isProductionEnvironment,
    });
  }
  if (result.totpChallengeToken) {
    response.cookies.set(TOTP_CHALLENGE_COOKIE, result.totpChallengeToken, {
      httpOnly: true,
      maxAge: 300,
      path: "/",
      sameSite: "lax",
      secure: isProductionEnvironment,
    });
  }
}

export function readOtpChallengeCookie(request: NextRequest): string {
  return request.cookies.get(OTP_CHALLENGE_COOKIE)?.value ?? "";
}
