/**
 * Catalogue pur du BlackWorld Pass mensuel (client-safe & server-safe).
 *
 * Règles produit :
 * - Exclusif à BlackWorld (jamais exposé en mode BlackLine Classique) ;
 * - 50 paliers par mois (`PASS_TOTAL_TIERS = 50`) ;
 * - 150 BW par palier (`PASS_TIER_COST_BW = 150`), déblocage séquentiel 1 → 50 ;
 * - Chaque palier offre UNE récompense concrète ET UN boost actif ;
 * - Réinitialisation automatique chaque mois (`monthKey` au format `YYYY-MM`) ;
 * - Aucun numéro de saison affiché : uniquement le mois et l'année en français.
 */

export const PASS_TOTAL_TIERS = 50;
export const PASS_TIER_COST_BW = 150;

/** Prime BW du dernier palier, en plus de son véhicule. */
export const PASS_FINAL_TIER_BONUS_BW = 500;

/**
 * Plafond du DELTA de BW qu'un claim peut créditer (M-51).
 *
 * Le jeu gagne ses BW localement (progression solo par décision produit) ;
 * le claim est le seul point de rencontre avec le serveur. Le client ne
 * transmet plus un solde ABSOLU (un `walletBw: 1_000_000` créditait le compte
 * entier), mais un delta de BW gagné, que le serveur plafonne. Le solde
 * `BlackworldWallet` reste modifié exclusivement par le serveur, dans la
 * transaction de claim : crédit borné, débit atomique, récompense.
 */
export const PASS_WALLET_MAX_DELTA_BW = 2_000;

export type BlackworldPassRewardKind =
  | "bw"
  | "xp"
  | "skin"
  | "outfit"
  | "vehicle"
  | "weapon"
  | "gear";

export type BlackworldPassBoostKind =
  | "bw_mult"
  | "xp_mult"
  | "stamina"
  | "armor"
  | "vehicle_durability";

export type BlackworldPassTierDef = {
  boostDurationMin: number;
  boostKind: BlackworldPassBoostKind;
  boostLabel: string;
  boostValue: number;
  color: string;
  costBw: number;
  monthKey: string;
  rewardDescription: string;
  rewardKind: BlackworldPassRewardKind;
  rewardName: string;
  rewardTarget: string;
  tier: number;
};

const MOIS_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

/** Retourne la clé mensuelle UTC `YYYY-MM` (réinitialisation automatique chaque mois). */
export function currentPassMonthKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function isValidPassMonthKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/**
 * Libellé strict « Mois Année » en français (ex. « Novembre 2026 »).
 * Ne mentionne jamais de numéro de saison.
 */
export function formatPassMonthLabel(monthKey: string): string {
  if (!isValidPassMonthKey(monthKey)) {
    return formatPassMonthLabel(currentPassMonthKey());
  }
  const [yearStr, monthStr] = monthKey.split("-");
  const monthIdx = Number(monthStr) - 1;
  return `${MOIS_FR[monthIdx] ?? "Janvier"} ${yearStr}`;
}

function hashMonthSeed(monthKey: string): number {
  let h = 2_166_136_261;
  for (let i = 0; i < monthKey.length; i++) {
    h ^= monthKey.charCodeAt(i);
    h = Math.imul(h, 16_777_619);
  }
  return h >>> 0;
}

const BOOST_ROTATION: readonly {
  color: string;
  durationMin: number;
  kind: BlackworldPassBoostKind;
  label: (v: number) => string;
  value: number;
}[] = [
  {
    color: "#f2c954",
    durationMin: 30,
    kind: "bw_mult",
    label: (v) => `Boost primes BW +${v} % (30 min)`,
    value: 20,
  },
  {
    color: "#c79cff",
    durationMin: 30,
    kind: "xp_mult",
    label: (v) => `Boost XP +${v} % (30 min)`,
    value: 25,
  },
  {
    color: "#52e6c8",
    durationMin: 35,
    kind: "stamina",
    label: (v) => `Boost endurance sprint +${v} % (35 min)`,
    value: 20,
  },
  {
    color: "#75b8ff",
    durationMin: 30,
    kind: "armor",
    label: (v) => `Renfort Kevlar +${v} armure`,
    value: 25,
  },
  {
    color: "#82e89c",
    durationMin: 40,
    kind: "vehicle_durability",
    label: (v) => `Châssis véhicule +${v} % (40 min)`,
    value: 25,
  },
];

const MILESTONE_REWARDS: Record<
  number,
  {
    color: string;
    description: string;
    kind: BlackworldPassRewardKind;
    name: string;
    target: string;
  }
> = {
  5: {
    color: "#9ba8b0",
    description:
      "Finition acier brossé d'atelier débloquée pour votre arsenal.",
    kind: "skin",
    name: "Skin Acier Brossé",
    target: "brushed_steel",
  },
  10: {
    color: "#363230",
    description: "Blouson cuir urbain réaliste pour parcourir Blackowl.",
    kind: "outfit",
    name: "Tenue Veste Cuir Urbaine",
    target: "leather_urban",
  },
  15: {
    color: "#7a5235",
    description: "Crosse en noyer huilé inspirée de l'armurerie classique.",
    kind: "skin",
    name: "Skin Noyer Classique",
    target: "classic_walnut",
  },
  20: {
    color: "#4e6f82",
    description:
      "Scooter urbain 300 livré directement dans votre garage Villa.",
    kind: "vehicle",
    name: "Scooter Urbain 300",
    target: "scooter_300",
  },
  25: {
    color: "#2f3842",
    description: "Costume anthracite sur mesure pour les opérations en ville.",
    kind: "outfit",
    name: "Tenue Costume Diplomate",
    target: "diplomat",
  },
  30: {
    color: "#bcc7ce",
    description: "Alliage titane satiné haute précision pour vos armes.",
    kind: "skin",
    name: "Skin Titane Satiné",
    target: "satin_titanium",
  },
  35: {
    color: "#566470",
    description:
      "Break Touring V6 statutaire ajouté à votre collection garage.",
    kind: "vehicle",
    name: "Break Touring V6",
    target: "touring_v6",
  },
  40: {
    color: "#29323b",
    description: "Tenue garde rapprochée avec gilet pare-balles discret.",
    kind: "outfit",
    name: "Tenue Garde Rapprochée",
    target: "bodyguard",
  },
  45: {
    color: "#7c4330",
    description:
      "Moto Café-Racer 900 au réservoir galbé livrée dans le garage.",
    kind: "vehicle",
    name: "Moto Café-Racer 900",
    target: "moto_caferacer",
  },
  50: {
    color: "#2e4766",
    description:
      "Récompense ultime du mois : Coupé GT-8 Prestige + prime 500 BW.",
    kind: "vehicle",
    name: "Coupé GT-8 Prestige",
    target: "gt8_coupe",
  },
};

/**
 * Génère les 50 paliers déterministes du mois `monthKey` et applique les
 * éventuelles surcharges enregistrées en base via `scripts/admin.ts`.
 */
export function buildMonthlyPassTiers(
  monthKey: string = currentPassMonthKey(),
  overrides: readonly Partial<BlackworldPassTierDef>[] = []
): BlackworldPassTierDef[] {
  const safeKey = isValidPassMonthKey(monthKey)
    ? monthKey
    : currentPassMonthKey();
  const seed = hashMonthSeed(safeKey);
  const overrideMap = new Map<number, Partial<BlackworldPassTierDef>>();
  for (const ov of overrides) {
    if (
      typeof ov.tier === "number" &&
      ov.tier >= 1 &&
      ov.tier <= PASS_TOTAL_TIERS
    ) {
      overrideMap.set(ov.tier, ov);
    }
  }

  const tiers: BlackworldPassTierDef[] = [];
  for (let tier = 1; tier <= PASS_TOTAL_TIERS; tier++) {
    const boostSpec =
      BOOST_ROTATION[(tier + (seed % 5)) % BOOST_ROTATION.length];
    const scaledBoostValue =
      boostSpec.value +
      (tier >= 40 ? 15 : tier >= 25 ? 10 : tier >= 10 ? 5 : 0);
    const scaledDuration =
      boostSpec.durationMin + (tier % 10 === 0 ? 20 : tier % 5 === 0 ? 10 : 0);

    const milestone = MILESTONE_REWARDS[tier];
    let base: BlackworldPassTierDef;

    if (milestone) {
      base = {
        boostDurationMin: scaledDuration,
        boostKind: boostSpec.kind,
        boostLabel: boostSpec.label(scaledBoostValue),
        boostValue: scaledBoostValue,
        color: milestone.color,
        costBw: PASS_TIER_COST_BW,
        monthKey: safeKey,
        rewardDescription: milestone.description,
        rewardKind: milestone.kind,
        rewardName: milestone.name,
        rewardTarget: milestone.target,
        tier,
      };
    } else if (tier % 3 === 1) {
      const bwAmount = 90 + Math.floor(tier / 5) * 15;
      base = {
        boostDurationMin: scaledDuration,
        boostKind: boostSpec.kind,
        boostLabel: boostSpec.label(scaledBoostValue),
        boostValue: scaledBoostValue,
        color: "#f2c954",
        costBw: PASS_TIER_COST_BW,
        monthKey: safeKey,
        rewardDescription: `Enveloppe de trésorerie Blackowl : +${bwAmount} BW crédités immédiatement.`,
        rewardKind: "bw",
        rewardName: `Prime +${bwAmount} BW`,
        rewardTarget: String(bwAmount),
        tier,
      };
    } else if (tier % 3 === 2) {
      const xpAmount = 260 + tier * 12;
      base = {
        boostDurationMin: scaledDuration,
        boostKind: boostSpec.kind,
        boostLabel: boostSpec.label(scaledBoostValue),
        boostValue: scaledBoostValue,
        color: "#6cf0a8",
        costBw: PASS_TIER_COST_BW,
        monthKey: safeKey,
        rewardDescription: `Dossier tactique validé : +${xpAmount} XP vers votre prochain grade.`,
        rewardKind: "xp",
        rewardName: `Dossier +${xpAmount} XP`,
        rewardTarget: String(xpAmount),
        tier,
      };
    } else {
      const gearIndex = (tier + seed) % 3;
      const gearName =
        gearIndex === 0
          ? "Pack Munitions & Armure"
          : gearIndex === 1
            ? "Kit Entretien Garage"
            : "Trousse Médicale Pro";
      const gearTarget =
        gearIndex === 0
          ? "ammo_armor_pack"
          : gearIndex === 1
            ? "garage_service_kit"
            : "medkit_pro";
      base = {
        boostDurationMin: scaledDuration,
        boostKind: boostSpec.kind,
        boostLabel: boostSpec.label(scaledBoostValue),
        boostValue: scaledBoostValue,
        color: "#75b8ff",
        costBw: PASS_TIER_COST_BW,
        monthKey: safeKey,
        rewardDescription:
          "Équipement de terrain livré instantanément dans votre inventaire BlackWorld.",
        rewardKind: "gear",
        rewardName: gearName,
        rewardTarget: gearTarget,
        tier,
      };
    }

    const ov = overrideMap.get(tier);
    if (ov) {
      tiers.push({
        ...base,
        ...ov,
        costBw:
          typeof ov.costBw === "number" && ov.costBw > 0
            ? ov.costBw
            : PASS_TIER_COST_BW,
        monthKey: safeKey,
        tier,
      });
    } else {
      tiers.push(base);
    }
  }

  return tiers;
}

/**
 * Montant BW crédité par un palier (0 si la récompense n'est pas en BW).
 * Le dernier palier ajoute sa prime forfaitaire.
 */
export function passRewardBw(tier: BlackworldPassTierDef): number {
  const prime = tier.tier === PASS_TOTAL_TIERS ? PASS_FINAL_TIER_BONUS_BW : 0;
  if (tier.rewardKind !== "bw") {
    return prime;
  }
  const montant = Number.parseInt(tier.rewardTarget, 10);
  return (Number.isFinite(montant) && montant > 0 ? montant : 0) + prime;
}

/** Vérifie le déblocage séquentiel strict (palier 1 → 2 → … → 50). */
export function nextUnlockablePassTier(
  claimedTiers: readonly number[]
): number {
  const valid = new Set(
    claimedTiers.filter(
      (t) => Number.isInteger(t) && t >= 1 && t <= PASS_TOTAL_TIERS
    )
  );
  for (let t = 1; t <= PASS_TOTAL_TIERS; t++) {
    if (!valid.has(t)) {
      return t;
    }
  }
  return PASS_TOTAL_TIERS + 1;
}
