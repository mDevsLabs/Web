import "server-only";
import type { CanonicalTier } from "@/lib/auth/plan";
import {
  reserveWeeklyTokenQuota,
  type WeeklyTokenQuotaReservation,
} from "@/lib/chat/auth";
import { getWeeklyAiTokenUsage } from "@/lib/db/queries";
import { getPersistedTier } from "@/lib/db/users";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";

/**
 * Contrôle du forfait et réservation atomique du quota hebdomadaire en mode
 * fail-closed (BUG-03).
 *
 * Si le forfait ou la réservation hebdomadaire échoue en base, l'exécution est
 * différée exactement comme lorsque le quota est épuisé : aucune exécution
 * gratuite n'est autorisée et deux tâches concurrentes au plafond ne passent
 * pas ensemble.
 */
export async function checkPlanningWeeklyQuota(
  userId: string
): Promise<
  | { allowed: true; tier: CanonicalTier }
  | { allowed: false; reason: "quota_exhausted" | "quota_unavailable" }
> {
  const persisted = await getPersistedTier({ userId });
  if (!persisted.ok) {
    return { allowed: false, reason: "quota_unavailable" };
  }
  const used = await getWeeklyAiTokenUsage({ userId });
  if (used === null) {
    return { allowed: false, reason: "quota_unavailable" };
  }
  const limit = getTierChatWeeklyLimit(persisted.tier);
  if (limit > 0 && used >= limit) {
    return { allowed: false, reason: "quota_exhausted" };
  }
  return { allowed: true, tier: persisted.tier };
}

export async function reservePlanningWeeklyQuota(
  userId: string,
  reserveTokens: number
): Promise<
  | {
      allowed: true;
      reservation: WeeklyTokenQuotaReservation;
      tier: CanonicalTier;
    }
  | { allowed: false; reason: "quota_exhausted" | "quota_unavailable" }
> {
  const persisted = await getPersistedTier({ userId });
  if (!persisted.ok) {
    return { allowed: false, reason: "quota_unavailable" };
  }
  const reservation = await reserveWeeklyTokenQuota({
    reserveTokens,
    tier: persisted.tier,
    userId,
  });
  if (reservation.response) {
    return {
      allowed: false,
      reason:
        reservation.response.status === 503
          ? "quota_unavailable"
          : "quota_exhausted",
    };
  }
  return { allowed: true, reservation, tier: persisted.tier };
}

export function isAbortDeadlineError(
  error: unknown,
  abortSignal?: AbortSignal
): boolean {
  if (abortSignal?.aborted) {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}
