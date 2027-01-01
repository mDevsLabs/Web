// @ts-nocheck
/**
 * Réservation et règlement atomiques du quota hebdomadaire du chat mAI
 * Vibe. Extrait de `vibe-mai-chat.ts`.
 */
export async function reserveWeeklyTokens(
  sql: any,
  userId: number,
  weekStartStr: string,
  amount: number,
  limit: number
): Promise<{ ok: boolean; used: number }> {
  const current =
    await sql`SELECT tokens_used FROM weekly_usage WHERE user_id = ${userId}::integer AND week_start = ${weekStartStr}::date LIMIT 1`;
  const used = Number(current[0]?.tokens_used || 0);
  if (amount > limit) {
    return { ok: false, used };
  }
  const rows = await sql`
    INSERT INTO weekly_usage (user_id, week_start, tokens_used)
    VALUES (${userId}::integer, ${weekStartStr}::date, ${amount}::integer)
    ON CONFLICT (user_id, week_start)
    DO UPDATE SET tokens_used = weekly_usage.tokens_used + ${amount}::integer
    WHERE weekly_usage.tokens_used + ${amount}::integer <= ${limit}::integer
    RETURNING tokens_used
  `;
  if (rows.length > 0) {
    return { ok: true, used: Number(rows[0].tokens_used) };
  }
  const after =
    await sql`SELECT tokens_used FROM weekly_usage WHERE user_id = ${userId}::integer AND week_start = ${weekStartStr}::date LIMIT 1`;
  return { ok: false, used: Number(after[0]?.tokens_used || used) };
}

/** Ajuste la réservation à la consommation RÉELLE (une seule fois par requête). */
export async function settleWeeklyTokens(
  sql: any,
  userId: number,
  weekStartStr: string,
  delta: number
): Promise<void> {
  if (!Number.isFinite(delta) || delta === 0) return;
  if (delta > 0) {
    await sql`
      INSERT INTO weekly_usage (user_id, week_start, tokens_used)
      VALUES (${userId}::integer, ${weekStartStr}::date, ${Math.floor(delta)}::integer)
      ON CONFLICT (user_id, week_start)
      DO UPDATE SET tokens_used = weekly_usage.tokens_used + ${Math.floor(delta)}::integer
    `;
    return;
  }
  await sql`
    UPDATE weekly_usage
    SET tokens_used = GREATEST(0, tokens_used - ${Math.floor(-delta)}::integer)
    WHERE user_id = ${userId}::integer AND week_start = ${weekStartStr}::date
  `;
}
