import "server-only";

/**
 * Requêtes PostgreSQL Neon pour la boutique BlackWorld et le BlackWorld Pass.
 *
 * Le serveur fait foi : les articles de la boutique sont lus depuis
 * `BlackworldShopItem` et la progression mensuelle du Pass depuis
 * `BlackworldPassProgress` (clé composite `userId` + `monthKey` qui garantit
 * une réinitialisation automatique chaque mois).
 */

import { and, asc, eq, gte, sql } from "drizzle-orm";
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
  PASS_WALLET_MAX_DELTA_BW,
  passRewardBw,
} from "@/lib/blackline/pass-catalog";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  type BlackworldActiveBoostRecord,
  blackworldPassProgress,
  blackworldPassTier,
  blackworldShopItem,
  blackworldWallet,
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

type BlackworldPassTierRow = typeof blackworldPassTier.$inferSelect;

export type BlackworldPassState = {
  activeBoosts: BlackworldActiveBoostRecord[];
  balanceBw: number;
  claimedTiers: number[];
  costBw: number;
  monthKey: string;
  monthLabel: string;
  nextTier: number;
  tiers: BlackworldPassTierDef[];
  totalTiers: number;
};

/** Surcharges enregistrées en base, ramenées au contrat du catalogue. */
function surchargesDepuisLignes(
  rows: readonly BlackworldPassTierRow[]
): Partial<BlackworldPassTierDef>[] {
  return rows.map((row) => ({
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
  }));
}

/** Paliers revendiqués relus de la base : entiers, bornés, distincts, triés. */
function normaliserPaliersRevendiques(valeur: unknown): number[] {
  if (!Array.isArray(valeur)) {
    return [];
  }
  return [...new Set(valeur)]
    .filter(
      (tier): tier is number =>
        typeof tier === "number" &&
        Number.isInteger(tier) &&
        tier >= 1 &&
        tier <= PASS_TOTAL_TIERS
    )
    .sort((a, b) => a - b);
}

/**
 * Delta de BW déclaré par l'appareil, ramené à un entier positif borné par
 * `PASS_WALLET_MAX_DELTA_BW`. Un delta illisible vaut 0 : il ne crédite rien.
 */
function normaliserDelta(valeur: number | null | undefined): number {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) {
    return 0;
  }
  return Math.min(
    PASS_WALLET_MAX_DELTA_BW,
    Math.max(0, Math.floor(valeur))
  );
}

/** Même jour calendaire UTC — base du crédit « au plus une fois par jour ». */
function memeJourUtc(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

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
): Promise<BlackworldPassState> {
  await dbReady();
  const db = getDb();
  const monthKey = currentPassMonthKey(now);

  const [overrideRows, progressRows, walletRows] = await Promise.all([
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
    db
      .select({ balanceBw: blackworldWallet.balanceBw })
      .from(blackworldWallet)
      .where(eq(blackworldWallet.userId, userId))
      .limit(1),
  ]);

  const tiers = buildMonthlyPassTiers(
    monthKey,
    surchargesDepuisLignes(overrideRows)
  );
  const progress = progressRows[0];
  const claimedTiers = normaliserPaliersRevendiques(progress?.claimedTiers);

  const nowMs = now.getTime();
  const activeBoosts = Array.isArray(progress?.activeBoosts)
    ? progress.activeBoosts.filter((b) => Date.parse(b.expiresAt) > nowMs)
    : [];

  return {
    activeBoosts,
    balanceBw: Math.max(0, walletRows[0]?.balanceBw ?? 0),
    claimedTiers,
    costBw: PASS_TIER_COST_BW,
    monthKey,
    monthLabel: formatPassMonthLabel(monthKey),
    nextTier: nextUnlockablePassTier(claimedTiers),
    tiers,
    totalTiers: PASS_TOTAL_TIERS,
  };
}

export type BlackworldPassClaimResult =
  | (BlackworldPassState & {
      alreadyClaimed: boolean;
      creditedBw: number;
      ok: true;
      rewardBw: number;
      tier: BlackworldPassTierDef;
    })
  | {
      balanceBw?: number;
      code: "insufficient_funds" | "invalid_tier" | "not_found" | "sequence";
      message: string;
      ok: false;
    };

/**
 * Débloque un palier du Pass dans UNE transaction serveur.
 *
 * POURQUOI (BUG-M13) : le serveur validait le palier puis enregistrait la
 * progression sans jamais débiter le coût catalogue — un appel direct avec un
 * solde à 0 débloquait tout, et le client, qui débitait localement puis
 * envoyait le claim en asynchrone sans lire la réponse, affichait un état
 * « reçu » désynchronisé entre appareils.
 *
 * DÉSORMAIS : verrou consultatif par compte et par mois, lecture verrouillée
 * de la progression, débit conditionnel `balanceBw >= cost` (zéro ligne
 * affectée = refus), crédit de la récompense BW, puis écriture du palier. Un
 * rejeu du même palier ne débite rien (idempotence) ; deux claims concurrents
 * qui passent ensemble ne peuvent pas débiter deux fois.
 *
 * Le solde BW est gagné en local par le jeu (progression solo), mais le client
 * n'annonce plus un solde ABSOLU (M-51) : un `walletBw: 1_000_000` créditait
 * le compte entier en un appel. Il transmet un DELTA de BW gagné, que le
 * serveur plafonne (`PASS_WALLET_MAX_DELTA_BW`) et n'accepte qu'UNE FOIS par
 * jour UTC. Le solde serveur reste l'unique autorité du débit.
 */
export async function claimBlackworldPassTier(
  userId: string,
  requestedTier: number,
  now: Date = new Date(),
  walletDelta: number | null = null
): Promise<BlackworldPassClaimResult> {
  if (
    !Number.isInteger(requestedTier) ||
    requestedTier < 1 ||
    requestedTier > PASS_TOTAL_TIERS
  ) {
    return {
      code: "invalid_tier",
      message: "Numéro de palier invalide (1 à 50).",
      ok: false,
    };
  }

  await dbReady();
  const db = getDb();
  const monthKey = currentPassMonthKey(now);
  const monthLabel = formatPassMonthLabel(monthKey);

  return db.transaction(async (tx) => {
    // Sérialise les claims du même compte : le second voit le premier commité.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`blackworld-pass:${userId}:${monthKey}`}))`
    );

    const overrideRows = await tx
      .select()
      .from(blackworldPassTier)
      .where(eq(blackworldPassTier.monthKey, monthKey))
      .orderBy(asc(blackworldPassTier.tier));
    const tiers = buildMonthlyPassTiers(
      monthKey,
      surchargesDepuisLignes(overrideRows)
    );

    const [progress] = await tx
      .select()
      .from(blackworldPassProgress)
      .where(
        and(
          eq(blackworldPassProgress.userId, userId),
          eq(blackworldPassProgress.monthKey, monthKey)
        )
      )
      .for("update")
      .limit(1);

    const claimedTiers = normaliserPaliersRevendiques(progress?.claimedTiers);
    const nowMs = now.getTime();
    const activeBoosts = Array.isArray(progress?.activeBoosts)
      ? progress.activeBoosts.filter((b) => Date.parse(b.expiresAt) > nowMs)
      : [];

    const tierDef = tiers.find((t) => t.tier === requestedTier);
    if (!tierDef) {
      return {
        code: "not_found" as const,
        message: "Palier introuvable pour le mois en cours.",
        ok: false as const,
      };
    }

    // Portefeuille : ligne créée à la demande puis verrouillée, comme la
    // progression — le débit ne peut pas courir avec un autre claim. Le
    // `returning` distingue une ligne NEUVE (premier claim : le crédit du jour
    // est encore permis) d'une ligne existante (déjà créditée ou non).
    const walletCree = await tx
      .insert(blackworldWallet)
      .values({ userId })
      .onConflictDoNothing({ target: blackworldWallet.userId })
      .returning({ userId: blackworldWallet.userId });
    const walletEstNeuf = walletCree.length > 0;
    const [walletRow] = await tx
      .select()
      .from(blackworldWallet)
      .where(eq(blackworldWallet.userId, userId))
      .for("update")
      .limit(1);
    let balanceBw = Math.max(0, walletRow?.balanceBw ?? 0);

    const etatComplet = (
      paliers: readonly number[],
      boosts: readonly BlackworldActiveBoostRecord[],
      solde: number
    ): BlackworldPassState => ({
      activeBoosts: [...boosts],
      balanceBw: solde,
      claimedTiers: [...paliers],
      costBw: PASS_TIER_COST_BW,
      monthKey,
      monthLabel,
      nextTier: nextUnlockablePassTier(paliers),
      tiers,
      totalTiers: PASS_TOTAL_TIERS,
    });

    // Idempotence : un rejeu ne débite rien et ne crédite rien.
    if (claimedTiers.includes(requestedTier)) {
      return {
        ...etatComplet(claimedTiers, activeBoosts, balanceBw),
        alreadyClaimed: true as const,
        creditedBw: 0,
        ok: true as const,
        rewardBw: 0,
        tier: tierDef,
      };
    }

    const nextTier = nextUnlockablePassTier(claimedTiers);
    if (requestedTier !== nextTier) {
      return {
        code: "sequence" as const,
        message: `Déblocage séquentiel requis : débloquez d'abord le palier ${nextTier}.`,
        ok: false as const,
      };
    }

    // M-51 : le delta déclaré est crédité AU PLUS UNE FOIS par jour UTC et
    // plafonné. L'ancien mécanisme acceptait un solde absolu : un appel
    // `{"tier":1,"walletBw":1000000}` créditait le portefeuille entier et
    // débloquait tous les paliers. Le crédit ne remplace jamais le solde, il
    // s'y ajoute, et une ligne déjà mise à jour aujourd'hui n'en reçoit pas.
    const delta = normaliserDelta(walletDelta);
    const dejaCrediteAujourdhui =
      !walletEstNeuf &&
      walletRow?.updatedAt instanceof Date &&
      memeJourUtc(walletRow.updatedAt, now);
    let creditedBw = 0;
    if (delta > 0 && !dejaCrediteAujourdhui) {
      const [crediteDelta] = await tx
        .update(blackworldWallet)
        .set({
          balanceBw: sql`${blackworldWallet.balanceBw} + ${delta}`,
          updatedAt: now,
        })
        .where(eq(blackworldWallet.userId, userId))
        .returning({ balanceBw: blackworldWallet.balanceBw });
      balanceBw = crediteDelta?.balanceBw ?? balanceBw + delta;
      creditedBw = delta;
    }

    const costBw =
      Number.isFinite(tierDef.costBw) && tierDef.costBw > 0
        ? tierDef.costBw
        : PASS_TIER_COST_BW;

    // Débit atomique : la condition est dans l'UPDATE, et zéro ligne
    // affectée vaut refus — jamais un succès implicite.
    const [debite] = await tx
      .update(blackworldWallet)
      .set({
        balanceBw: sql`${blackworldWallet.balanceBw} - ${costBw}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(blackworldWallet.userId, userId),
          gte(blackworldWallet.balanceBw, costBw)
        )
      )
      .returning({ balanceBw: blackworldWallet.balanceBw });
    if (!debite) {
      return {
        balanceBw,
        code: "insufficient_funds" as const,
        message: `BW insuffisants : ${costBw} BW requis pour cette étape (solde ${balanceBw} BW).`,
        ok: false as const,
      };
    }
    balanceBw = debite.balanceBw;

    // Récompense BW créditée par le serveur dans la même transaction.
    const rewardBw = passRewardBw(tierDef);
    if (rewardBw > 0) {
      const [credite] = await tx
        .update(blackworldWallet)
        .set({
          balanceBw: sql`${blackworldWallet.balanceBw} + ${rewardBw}`,
          updatedAt: now,
        })
        .where(eq(blackworldWallet.userId, userId))
        .returning({ balanceBw: blackworldWallet.balanceBw });
      balanceBw = credite?.balanceBw ?? balanceBw + rewardBw;
    }

    const nextClaimed = [...claimedTiers, requestedTier].sort((a, b) => a - b);
    const expiresAt = new Date(
      now.getTime() + tierDef.boostDurationMin * 60_000
    ).toISOString();
    const newBoost: BlackworldActiveBoostRecord = {
      expiresAt,
      id: `${monthKey}-t${tierDef.tier}-${tierDef.boostKind}`,
      kind: tierDef.boostKind,
      label: tierDef.boostLabel,
      value: tierDef.boostValue,
    };
    const nextBoosts = [
      ...activeBoosts.filter((b) => b.kind !== tierDef.boostKind),
      newBoost,
    ];

    await tx
      .insert(blackworldPassProgress)
      .values({
        activeBoosts: nextBoosts,
        claimedTiers: nextClaimed,
        monthKey,
        updatedAt: now,
        userId,
      })
      .onConflictDoUpdate({
        set: {
          activeBoosts: nextBoosts,
          claimedTiers: nextClaimed,
          updatedAt: now,
        },
        target: [
          blackworldPassProgress.userId,
          blackworldPassProgress.monthKey,
        ],
      });

    return {
      ...etatComplet(nextClaimed, nextBoosts, balanceBw),
      alreadyClaimed: false as const,
      creditedBw,
      ok: true as const,
      rewardBw,
      tier: tierDef,
    };
  });
}
