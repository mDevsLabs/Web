import "server-only";

/**
 * Requêtes PostgreSQL Neon pour la boutique BlackWorld et le BlackWorld Pass.
 *
 * Le serveur fait foi : les articles de la boutique sont lus depuis
 * `BlackworldShopItem` et la progression mensuelle du Pass depuis
 * `BlackworldPassProgress` (clé composite `userId` + `monthKey` qui garantit
 * une réinitialisation automatique chaque mois).
 */

import { and, asc, eq } from "drizzle-orm";
import {
  type BlackworldPassBoostKind,
  type BlackworldPassRewardKind,
  type BlackworldPassTierDef,
  buildMonthlyPassTiers,
  currentPassMonthKey,
  formatPassMonthLabel,
  nextUnlockablePassTier,
  PASS_TIER_COST_BW,
  PASS_TOTAL_TIERS,
} from "@/lib/blackline/pass-catalog";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  type BlackworldActiveBoostRecord,
  blackworldPassProgress,
  blackworldPassTier,
  blackworldShopItem,
} from "@/lib/db/schema";

export type BlackworldShopItemDto = {
  color: string;
  description: string;
  id: string;
  kind: string;
  metadata: Record<string, unknown>;
  name: string;
  price: number;
  rarity: string;
  source: string;
  subtitle: string;
  target: string;
};

const VALID_SHOP_KINDS = new Set([
  "weapon",
  "vehicle",
  "skin",
  "outfit",
  "shot",
  "kill",
  "boost",
]);

const VALID_REWARD_KINDS = new Set<BlackworldPassRewardKind>([
  "bw",
  "xp",
  "skin",
  "outfit",
  "vehicle",
  "weapon",
  "gear",
]);

const VALID_BOOST_KINDS = new Set<BlackworldPassBoostKind>([
  "bw_mult",
  "xp_mult",
  "stamina",
  "armor",
  "vehicle_durability",
]);

export async function listBlackworldShopItems(): Promise<
  BlackworldShopItemDto[]
> {
  await dbReady();
  const rows = await getDb()
    .select()
    .from(blackworldShopItem)
    .where(eq(blackworldShopItem.isActive, true))
    .orderBy(asc(blackworldShopItem.kind), asc(blackworldShopItem.price));

  return rows.flatMap((row) =>
    VALID_SHOP_KINDS.has(row.kind)
      ? [
          {
            color: row.color,
            description: row.description,
            id: row.id,
            kind: row.kind,
            metadata: row.metadata ?? {},
            name: row.name,
            price: row.price,
            rarity: row.rarity,
            source: row.source,
            subtitle: row.subtitle,
            target: row.target,
          },
        ]
      : []
  );
}

export async function getBlackworldPassState(
  userId: string,
  now: Date = new Date()
): Promise<{
  activeBoosts: BlackworldActiveBoostRecord[];
  claimedTiers: number[];
  costBw: number;
  monthKey: string;
  monthLabel: string;
  nextTier: number;
  tiers: BlackworldPassTierDef[];
  totalTiers: number;
}> {
  await dbReady();
  const db = getDb();
  const monthKey = currentPassMonthKey(now);

  const [overrideRows, progressRows] = await Promise.all([
    db
      .select()
      .from(blackworldPassTier)
      .where(eq(blackworldPassTier.monthKey, monthKey))
      .orderBy(asc(blackworldPassTier.tier)),
    db
      .select()
      .from(blackworldPassProgress)
      .where(
        and(
          eq(blackworldPassProgress.userId, userId),
          eq(blackworldPassProgress.monthKey, monthKey)
        )
      )
      .limit(1),
  ]);

  const overrides: Partial<BlackworldPassTierDef>[] = overrideRows.map(
    (row) => ({
      boostDurationMin: row.boostDurationMin,
      boostKind: VALID_BOOST_KINDS.has(row.boostKind as BlackworldPassBoostKind)
        ? (row.boostKind as BlackworldPassBoostKind)
        : "bw_mult",
      boostLabel: row.boostLabel,
      boostValue: row.boostValue,
      color: row.color,
      costBw: row.costBw,
      monthKey: row.monthKey,
      rewardDescription: row.rewardDescription,
      rewardKind: VALID_REWARD_KINDS.has(
        row.rewardKind as BlackworldPassRewardKind
      )
        ? (row.rewardKind as BlackworldPassRewardKind)
        : "bw",
      rewardName: row.rewardName,
      rewardTarget: row.rewardTarget,
      tier: row.tier,
    })
  );

  const tiers = buildMonthlyPassTiers(monthKey, overrides);
  const progress = progressRows[0];
  const claimedTiers = Array.isArray(progress?.claimedTiers)
    ? [...new Set(progress.claimedTiers)]
        .filter((t) => Number.isInteger(t) && t >= 1 && t <= PASS_TOTAL_TIERS)
        .sort((a, b) => a - b)
    : [];

  const nowMs = now.getTime();
  const activeBoosts = Array.isArray(progress?.activeBoosts)
    ? progress.activeBoosts.filter((b) => Date.parse(b.expiresAt) > nowMs)
    : [];

  return {
    activeBoosts,
    claimedTiers,
    costBw: PASS_TIER_COST_BW,
    monthKey,
    monthLabel: formatPassMonthLabel(monthKey),
    nextTier: nextUnlockablePassTier(claimedTiers),
    tiers,
    totalTiers: PASS_TOTAL_TIERS,
  };
}

export async function claimBlackworldPassTier(
  userId: string,
  requestedTier: number,
  now: Date = new Date()
): Promise<
  | {
      activeBoosts: BlackworldActiveBoostRecord[];
      claimedTiers: number[];
      monthKey: string;
      monthLabel: string;
      nextTier: number;
      ok: true;
      tier: BlackworldPassTierDef;
    }
  | { message: string; ok: false }
> {
  if (
    !Number.isInteger(requestedTier) ||
    requestedTier < 1 ||
    requestedTier > PASS_TOTAL_TIERS
  ) {
    return { message: "Numéro de palier invalide (1 à 50).", ok: false };
  }

  const state = await getBlackworldPassState(userId, now);
  if (state.claimedTiers.includes(requestedTier)) {
    return { message: "Ce palier du mois est déjà débloqué.", ok: false };
  }
  if (requestedTier !== state.nextTier) {
    return {
      message: `Déblocage séquentiel requis : débloquez d'abord le palier ${state.nextTier}.`,
      ok: false,
    };
  }

  const tierDef = state.tiers.find((t) => t.tier === requestedTier);
  if (!tierDef) {
    return { message: "Palier introuvable pour le mois en cours.", ok: false };
  }

  const nextClaimed = [...state.claimedTiers, requestedTier].sort(
    (a, b) => a - b
  );
  const expiresAt = new Date(
    now.getTime() + tierDef.boostDurationMin * 60_000
  ).toISOString();
  const newBoost: BlackworldActiveBoostRecord = {
    expiresAt,
    id: `${state.monthKey}-t${tierDef.tier}-${tierDef.boostKind}`,
    kind: tierDef.boostKind,
    label: tierDef.boostLabel,
    value: tierDef.boostValue,
  };
  const nextBoosts = [
    ...state.activeBoosts.filter((b) => b.kind !== tierDef.boostKind),
    newBoost,
  ];

  await dbReady();
  const db = getDb();
  await db
    .insert(blackworldPassProgress)
    .values({
      activeBoosts: nextBoosts,
      claimedTiers: nextClaimed,
      monthKey: state.monthKey,
      updatedAt: now,
      userId,
    })
    .onConflictDoUpdate({
      set: {
        activeBoosts: nextBoosts,
        claimedTiers: nextClaimed,
        updatedAt: now,
      },
      target: [blackworldPassProgress.userId, blackworldPassProgress.monthKey],
    });

  return {
    activeBoosts: nextBoosts,
    claimedTiers: nextClaimed,
    monthKey: state.monthKey,
    monthLabel: state.monthLabel,
    nextTier: nextUnlockablePassTier(nextClaimed),
    ok: true,
    tier: tierDef,
  };
}
