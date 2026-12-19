/**
 * ============================================================================
 * VIBE — Auteurs cachés (lib/vibe/server/queries/hidden-users.ts)
 * ============================================================================
 *
 * Réplique serveur de `resolveHiddenUserIds` (`vibe-common.ts`) : les
 * comptes masqués (mute) et bloqués dans les DEUX sens, exclus de tous les
 * flux. C-05 : échoue fermé en propageant toute erreur DB ou l'absence de
 * connexion pour un utilisateur authentifié (pas de liste vide en fallback).
 */
import "server-only";
import { vibeSql } from "../db";

export async function resolveHiddenUserIds(
  currentUserId: number | null
): Promise<{
  blockedIds: number[];
  mutedIds: number[];
}> {
  if (!currentUserId) {
    return { blockedIds: [], mutedIds: [] };
  }
  const sql = vibeSql();
  if (!sql) {
    throw new Error("Base Vibe indisponible pour vérifier les blocages.");
  }
  const [mutedRows, blockedRows] = await Promise.all([
    sql`SELECT muted_user_id FROM muted_users WHERE user_id = ${currentUserId}`,
    sql`
      SELECT blocked_user_id FROM blocked_users WHERE user_id = ${currentUserId}
      UNION
      SELECT user_id FROM blocked_users WHERE blocked_user_id = ${currentUserId}
    `,
  ]);
  return {
    blockedIds: blockedRows
      .map((r: any) => Number(r.blocked_user_id))
      .filter(Boolean),
    mutedIds: mutedRows
      .map((r: any) => Number(r.muted_user_id))
      .filter(Boolean),
  };
}
