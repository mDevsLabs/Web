import "server-only";

import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";
import { vibeSql } from "@/lib/vibe/server/db";

/**
 * Pont d'identité serveur entre l'hôte mAI et le backend Vibe.
 *
 * Respecte l'invariant d'identité canonique : l'ID canonique prime toujours,
 * et la correspondance par email / pseudonyme n'est sollicitée que sous
 * `CHAT_OWNER_LEGACY_MATCH` (fail-closed : renvoie `null` si introuvable).
 */
export async function resolveVibeNumericUid(params: {
  email?: string | null;
  userId?: string | null;
  username?: string | null;
}): Promise<{
  sql: NonNullable<ReturnType<typeof vibeSql>>;
  uid: number;
} | null> {
  const sql = vibeSql();
  if (!sql) {
    return null;
  }

  const rawId = String(params.userId ?? "").trim();
  const email = String(params.email ?? "")
    .trim()
    .toLowerCase();
  const username = String(params.username ?? "")
    .trim()
    .toLowerCase();

  if (!rawId && !email && !username) {
    return null;
  }

  try {
    const legacy = legacyIdentityMatchEnabled();
    const rows = await sql`
      SELECT id FROM users
      WHERE LOWER(COALESCE(username, '')) NOT IN ('mai', 'bot')
        AND LOWER(COALESCE(email, '')) <> 'mai@vibe.ai'
        AND (
          id::text = ${rawId}
          OR (
            ${legacy}::boolean
            AND (
              (LOWER(email) = ${email} AND ${email} <> '')
              OR (LOWER(username) = ${username} AND ${username} <> '')
            )
          )
        )
      ORDER BY (id::text = ${rawId}) DESC, id
      LIMIT 1
    `;
    const parsedId = Number(rows[0]?.id);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      return null;
    }
    return { sql, uid: parsedId };
  } catch {
    return null;
  }
}
