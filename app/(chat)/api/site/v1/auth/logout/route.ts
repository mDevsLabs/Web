import { decodeJwt } from "jose";
import { type NextRequest, NextResponse } from "next/server";
import { invalidateSettingsCache } from "@/lib/account/settings-cache";
import { errorResponse } from "@/lib/api/error-response";
import {
  getMaiSessionToken,
  invalidateMaiUserCache,
  markMaiSessionRevoked,
  removeMaiSessionToken,
} from "@/lib/auth/session";
import {
  hashSessionToken,
  revokeJtiInRedis,
  revokeTokenInRedis,
} from "@/lib/auth/session-revocation";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";
import { isSameOriginRequest } from "@/lib/site/auth-http";

export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return errorResponse("invalid_request", {
      message: "Origine de la requête refusée.",
    });
  }

  const token = await getMaiSessionToken();
  await removeMaiSessionToken();

  if (token) {
    const tokenHash = hashSessionToken(token);
    const tokenHashLabel = `sha256:${tokenHash}`;
    let jti: string | null = null;
    let ttlSeconds = 7 * 24 * 60 * 60;

    try {
      const payload = decodeJwt(token);
      if (typeof payload.jti === "string" && payload.jti.trim()) {
        jti = payload.jti.trim();
      }
      if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
        const remaining = Math.ceil(payload.exp - Date.now() / 1000);
        if (remaining > 0) {
          ttlSeconds = remaining;
        }
      }
    } catch {
      // Jeton illisible : le cookie est déjà effacé ci-dessus.
    }

    invalidateMaiUserCache(token);
    invalidateSettingsCache(token);
    markMaiSessionRevoked(token, ttlSeconds * 1000);

    await Promise.allSettled([
      revokeTokenInRedis(token, { ttlSeconds }),
      ...(jti ? [revokeJtiInRedis(jti, { ttlSeconds })] : []),
    ]);

    try {
      await dbReady();
      const sql = getRawClient();
      if (sql) {
        const expiresAtIso = new Date(
          Date.now() + ttlSeconds * 1000
        ).toISOString();
        await sql`
          INSERT INTO token_blacklist (token, revoked_at, expires_at)
          VALUES (${tokenHashLabel}, NOW(), ${expiresAtIso}::timestamp)
          ON CONFLICT (token) DO NOTHING
        `;
        if (jti) {
          await sql`
            INSERT INTO token_blacklist (token, revoked_at, expires_at)
            VALUES (${`jti:${jti}`}, NOW(), ${expiresAtIso}::timestamp)
            ON CONFLICT (token) DO NOTHING
          `;
        }
      }
    } catch {
      // La révocation Redis/mémoire protège déjà ; l'échec SQL reste non bloquant.
    }
  }

  return NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
