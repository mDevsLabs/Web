import { decodeJwt } from "jose";
import { NextResponse } from "next/server";
import {
  invalidateMaiUserCache,
  markMaiSessionRevoked,
} from "@/lib/auth/session";
import {
  hashSessionToken,
  revokeJtiInRedis,
  revokeTokenInRedis,
} from "@/lib/auth/session-revocation";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { dbReady, getRawClient } from "@/lib/db/queries/connection";

export async function POST(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const token = auth.token;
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
    // Le jeton a déjà été vérifié par requireCodeBearerUser.
  }

  invalidateMaiUserCache(token);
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
      await sql`
        DELETE FROM connected_devices
        WHERE user_id = ${auth.userId}::text
          AND (token_hash = ${tokenHashLabel} OR (${jti}::text IS NOT NULL AND token_jti = ${jti}))
      `;
    }
  } catch {
    // La révocation mémoire/Redis protège déjà ; l'échec SQL reste non bloquant.
  }

  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
