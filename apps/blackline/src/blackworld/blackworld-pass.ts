/**
 * ============================================================================
 * BLACKWORLD PASS MENSUEL — 50 PALIERS · 150 BW / ÉTAPE · RÉINITIALISATION MENSUELLE
 * ============================================================================
 *
 * Exclusivement réservé à BlackWorld (inaccessible en mode BlackLine Classique) :
 *  - 50 paliers mensuels générés de façon déterministe pour `YYYY-MM` ;
 *  - En-tête strict « Mois Année » (ex. « Novembre 2026 »), sans numéro de saison ;
 *  - 150 BW par étape, déblocage séquentiel (1 → 50) ;
 *  - Chaque étape offre une récompense ET un boost actif ;
 *  - Synchronisation PostgreSQL Neon via `/api/blackline/pass` avec repli localStorage.
 */

import {
  grantCollectionItem,
  integer,
  mergeRemoteShopItems,
  SHOP_ITEMS,
  wallet,
} from '../../lib/game/shop-catalog.js';
import { saveProfile, saveRemoteShopCache } from '../storage.ts';
import type { BlackWorldSave, Profile } from '../types.ts';
import { activeBoostBonus, getActiveBoosts, type ActivePassBoost } from './blackworld-boosts.ts';
export { activeBoostBonus, getActiveBoosts, type ActivePassBoost } from './blackworld-boosts.ts';

export const PASS_TOTAL_TIERS = 50;
export const PASS_TIER_COST_BW = 150;

export type PassRewardKind = 'bw' | 'xp' | 'skin' | 'outfit' | 'vehicle' | 'weapon' | 'gear';
export type PassBoostKind = 'bw_mult' | 'xp_mult' | 'stamina' | 'armor' | 'vehicle_durability';

export interface PassTierDef {
  monthKey: string;
  tier: number;
  costBw: number;
  rewardKind: PassRewardKind;
  rewardTarget: string;
  rewardName: string;
  rewardDescription: string;
  boostKind: PassBoostKind;
  boostLabel: string;
  boostValue: number;
  boostDurationMin: number;
  color: string;
}

export interface PassClaimServerState {
  activeBoosts?: Array<{
    expiresAt: string;
    id: string;
    kind: string;
    label: string;
    value: number;
  }>;
  alreadyClaimed?: boolean;
  balanceBw?: number;
  claimedTiers?: number[];
  costBw?: number;
  monthKey?: string;
  rewardBw?: number;
  tier?: PassTierDef;
}

const MOIS_FR = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
] as const;

export function currentPassMonthKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function isValidPassMonthKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** Retourne strictement « Mois Année » en français (jamais de numéro de saison). */
export function formatPassMonthLabel(monthKey: string): string {
  if (!isValidPassMonthKey(monthKey)) return formatPassMonthLabel(currentPassMonthKey());
  const [y, m] = monthKey.split('-');
  return `${MOIS_FR[Number(m) - 1] ?? 'Janvier'} ${y}`;
}

function hashMonth(monthKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < monthKey.length; i++) {
    h ^= monthKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const BOOST_ROTATION: readonly {
  kind: PassBoostKind;
  value: number;
  durationMin: number;
  color: string;
  label: (v: number) => string;
}[] = [
  { kind: 'bw_mult', value: 20, durationMin: 30, color: '#f2c954', label: (v) => `Boost primes BW +${v} % (30 min)` },
  { kind: 'xp_mult', value: 25, durationMin: 30, color: '#c79cff', label: (v) => `Boost XP +${v} % (30 min)` },
  { kind: 'stamina', value: 20, durationMin: 35, color: '#52e6c8', label: (v) => `Boost endurance sprint +${v} % (35 min)` },
  { kind: 'armor', value: 25, durationMin: 30, color: '#75b8ff', label: (v) => `Renfort Kevlar +${v} armure` },
  { kind: 'vehicle_durability', value: 25, durationMin: 40, color: '#82e89c', label: (v) => `Châssis véhicule +${v} % (40 min)` },
];

const MILESTONES: Record<number, { kind: PassRewardKind; target: string; name: string; description: string; color: string }> = {
  5: { kind: 'skin', target: 'brushed_steel', name: 'Skin Acier Brossé', description: 'Finition acier brossé d’atelier débloquée pour votre arsenal.', color: '#9ba8b0' },
  10: { kind: 'outfit', target: 'leather_urban', name: 'Tenue Veste Cuir Urbaine', description: 'Blouson cuir urbain réaliste pour parcourir Blackowl.', color: '#363230' },
  15: { kind: 'skin', target: 'classic_walnut', name: 'Skin Noyer Classique', description: 'Crosse en noyer huilé inspirée de l’armurerie classique.', color: '#7a5235' },
  20: { kind: 'vehicle', target: 'scooter_300', name: 'Scooter Urbain 300', description: 'Scooter urbain 300 livré directement dans votre garage Villa.', color: '#4e6f82' },
  25: { kind: 'outfit', target: 'diplomat', name: 'Tenue Costume Diplomate', description: 'Costume anthracite sur mesure pour les opérations en ville.', color: '#2f3842' },
  30: { kind: 'skin', target: 'satin_titanium', name: 'Skin Titane Satiné', description: 'Alliage titane satiné haute précision pour vos armes.', color: '#bcc7ce' },
  35: { kind: 'vehicle', target: 'touring_v6', name: 'Break Touring V6', description: 'Break Touring V6 statutaire ajouté à votre collection garage.', color: '#566470' },
  40: { kind: 'outfit', target: 'bodyguard', name: 'Tenue Garde Rapprochée', description: 'Tenue garde rapprochée avec gilet pare-balles discret.', color: '#29323b' },
  45: { kind: 'vehicle', target: 'moto_caferacer', name: 'Moto Café-Racer 900', description: 'Moto Café-Racer 900 au réservoir galbé livrée dans le garage.', color: '#7c4330' },
  50: { kind: 'vehicle', target: 'gt8_coupe', name: 'Coupé GT-8 Prestige', description: 'Récompense ultime du mois : Coupé GT-8 Prestige + prime 500 BW.', color: '#2e4766' },
};

let remotePassMonth: string | null = null;
let remotePassTiers: PassTierDef[] | null = null;

export function buildLocalMonthlyPassTiers(monthKey: string = currentPassMonthKey()): PassTierDef[] {
  const safeKey = isValidPassMonthKey(monthKey) ? monthKey : currentPassMonthKey();
  if (remotePassMonth === safeKey && remotePassTiers && remotePassTiers.length === PASS_TOTAL_TIERS) {
    return remotePassTiers;
  }
  const seed = hashMonth(safeKey);
  const tiers: PassTierDef[] = [];
  for (let tier = 1; tier <= PASS_TOTAL_TIERS; tier++) {
    const boost = BOOST_ROTATION[(tier + (seed % 5)) % BOOST_ROTATION.length];
    const scaledVal = boost.value + (tier >= 40 ? 15 : tier >= 25 ? 10 : tier >= 10 ? 5 : 0);
    const scaledDur = boost.durationMin + (tier % 10 === 0 ? 20 : tier % 5 === 0 ? 10 : 0);
    const ms = MILESTONES[tier];
    if (ms) {
      tiers.push({
        monthKey: safeKey,
        tier,
        costBw: PASS_TIER_COST_BW,
        rewardKind: ms.kind,
        rewardTarget: ms.target,
        rewardName: ms.name,
        rewardDescription: ms.description,
        boostKind: boost.kind,
        boostLabel: boost.label(scaledVal),
        boostValue: scaledVal,
        boostDurationMin: scaledDur,
        color: ms.color,
      });
    } else if (tier % 3 === 1) {
      const bwAmount = 90 + Math.floor(tier / 5) * 15;
      tiers.push({
        monthKey: safeKey,
        tier,
        costBw: PASS_TIER_COST_BW,
        rewardKind: 'bw',
        rewardTarget: String(bwAmount),
        rewardName: `Prime +${bwAmount} BW`,
        rewardDescription: `Enveloppe de trésorerie Blackowl : +${bwAmount} BW crédités immédiatement.`,
        boostKind: boost.kind,
        boostLabel: boost.label(scaledVal),
        boostValue: scaledVal,
        boostDurationMin: scaledDur,
        color: '#f2c954',
      });
    } else if (tier % 3 === 2) {
      const xpAmount = 260 + tier * 12;
      tiers.push({
        monthKey: safeKey,
        tier,
        costBw: PASS_TIER_COST_BW,
        rewardKind: 'xp',
        rewardTarget: String(xpAmount),
        rewardName: `Dossier +${xpAmount} XP`,
        rewardDescription: `Dossier tactique validé : +${xpAmount} XP vers votre prochain grade.`,
        boostKind: boost.kind,
        boostLabel: boost.label(scaledVal),
        boostValue: scaledVal,
        boostDurationMin: scaledDur,
        color: '#6cf0a8',
      });
    } else {
      const idx = (tier + seed) % 3;
      tiers.push({
        monthKey: safeKey,
        tier,
        costBw: PASS_TIER_COST_BW,
        rewardKind: 'gear',
        rewardTarget: idx === 0 ? 'ammo_armor_pack' : idx === 1 ? 'garage_service_kit' : 'medkit_pro',
        rewardName: idx === 0 ? 'Pack Munitions & Armure' : idx === 1 ? 'Kit Entretien Garage' : 'Trousse Médicale Pro',
        rewardDescription: 'Équipement de terrain livré instantanément dans votre inventaire BlackWorld.',
        boostKind: boost.kind,
        boostLabel: boost.label(scaledVal),
        boostValue: scaledVal,
        boostDurationMin: scaledDur,
        color: '#75b8ff',
      });
    }
  }
  return tiers;
}

/** Retourne les paliers débloqués pour le mois courant (réinitialisation automatique si mois différent). */
export function claimedTiersForMonth(profile: Profile, monthKey: string = currentPassMonthKey()): number[] {
  const bw = profile.blackworld;
  if (!bw || bw.passMonth !== monthKey || !Array.isArray(bw.passClaimedTiers)) return [];
  return [...new Set(bw.passClaimedTiers.filter((t) => Number.isInteger(t) && t >= 1 && t <= PASS_TOTAL_TIERS))].sort(
    (a, b) => a - b
  );
}

export function nextPassTier(claimed: readonly number[]): number {
  const set = new Set(claimed);
  for (let t = 1; t <= PASS_TOTAL_TIERS; t++) {
    if (!set.has(t)) return t;
  }
  return PASS_TOTAL_TIERS + 1;
}

export function addTimedBoost(profile: Profile, boost: Omit<ActivePassBoost, 'expiresAt'>, durationMin: number, nowMs = Date.now()): void {
  const bw = ensureBwSave(profile);
  const current = getActiveBoosts(profile, nowMs).filter((b) => b.kind !== boost.kind);
  current.push({ ...boost, expiresAt: nowMs + durationMin * 60_000 });
  bw.activeBoosts = current;
}

function ensureBwSave(profile: Profile): BlackWorldSave {
  profile.blackworld = profile.blackworld ?? {
    lastDistrict: 'owl',
    difficulty: 'normal',
    discoveredDistricts: ['owl'],
    visitedBuildings: [],
    dialoguesCompleted: 0,
    shootoutsWon: 0,
    eventsWon: 0,
    reputation: {
      owl: 20,
      sylva: 0,
      givremur: 0,
      braise: 0,
      port_aigue: 0,
      apex_chantier: 0,
      foret_est: 10,
      montagnes_ouest: 10,
      lac_nord: 10,
      zoo_sud: 10,
    },
    playSeconds: 0,
    completedMissions: [],
    completedSideMissions: [],
    missionGrades: {},
    claimedChapters: [],
    contractsCompleted: 0,
    aircraftDowned: 0,
    npcMemory: {},
    nightSeconds: 0,
    safehouseVisits: 0,
    greenhouseHarvests: 0,
    arcadeBestMs: 0,
    viewpoints: [],
    codexDistricts: [],
  };
  return profile.blackworld;
}

/**
 * Débloque l'étape demandée du BlackWorld Pass (séquentiel 1 → 50, coût 150 BW).
 * Applique immédiatement la récompense + le boost actif au profil.
 */
export function unlockPassTierLocal(
  profile: Profile,
  tierNumber: number,
  now: Date = new Date()
): { ok: boolean; message: string; tier?: PassTierDef; armorBonus?: number } {
  const monthKey = currentPassMonthKey(now);
  const claimed = claimedTiersForMonth(profile, monthKey);
  if (claimed.includes(tierNumber)) {
    return { ok: false, message: 'Ce palier du mois est déjà débloqué.' };
  }
  const expected = nextPassTier(claimed);
  if (tierNumber !== expected) {
    return { ok: false, message: `Débloquez d’abord l’étape #${expected} avant le palier #${tierNumber}.` };
  }
  const tiers = buildLocalMonthlyPassTiers(monthKey);
  const def = tiers.find((t) => t.tier === tierNumber);
  if (!def) return { ok: false, message: 'Palier introuvable.' };
  const cost = def.costBw || PASS_TIER_COST_BW;
  if (wallet(profile) < cost) {
    return { ok: false, message: `BW insuffisants (${cost} BW requis pour cette étape).` };
  }

  const bw = ensureBwSave(profile);
  if (bw.passMonth !== monthKey) {
    bw.passMonth = monthKey;
    bw.passClaimedTiers = [];
  }
  bw.passSpent = integer(bw.passSpent) + cost;
  bw.passClaimedTiers = [...claimed, tierNumber].sort((a, b) => a - b);

  // Appliquer la récompense
  let armorBonus = 0;
  if (def.rewardKind === 'bw') {
    const amount = integer(Number(def.rewardTarget));
    profile.bwBonus = integer(profile.bwBonus) + amount;
  } else if (def.rewardKind === 'xp') {
    profile.xp = integer(profile.xp) + integer(Number(def.rewardTarget));
  } else if (def.rewardKind === 'skin' || def.rewardKind === 'outfit' || def.rewardKind === 'vehicle' || def.rewardKind === 'weapon') {
    const matching = SHOP_ITEMS.find((s) => s.kind === def.rewardKind && s.target === def.rewardTarget);
    if (matching) grantCollectionItem(profile, matching.id);
    if (tierNumber === PASS_TOTAL_TIERS) {
      profile.bwBonus = integer(profile.bwBonus) + 500;
    }
  } else if (def.rewardKind === 'gear') {
    armorBonus = 30;
  }

  // Activer le boost du palier
  if (def.boostKind === 'armor') {
    armorBonus = Math.max(armorBonus, def.boostValue);
  }
  addTimedBoost(
    profile,
    { id: `${monthKey}-t${tierNumber}-${def.boostKind}`, kind: def.boostKind, label: def.boostLabel, value: def.boostValue },
    def.boostDurationMin,
    now.getTime()
  );

  return {
    ok: true,
    message: `Étape #${tierNumber} débloquée : ${def.rewardName} + ${def.boostLabel} !`,
    tier: def,
    armorBonus,
  };
}

function normaliserPaliersServeur(valeur: unknown): number[] {
  if (!Array.isArray(valeur)) return [];
  return [...new Set(valeur)]
    .filter((t): t is number => typeof t === 'number' && Number.isInteger(t) && t >= 1 && t <= PASS_TOTAL_TIERS)
    .sort((a, b) => a - b);
}

function normaliserBoostsServeur(valeur: unknown): ActivePassBoost[] {
  if (!Array.isArray(valeur)) return [];
  return valeur.flatMap((entree) => {
    if (!entree || typeof entree !== 'object') return [];
    const boost = entree as Record<string, unknown>;
    const expiresAt = Date.parse(String(boost.expiresAt ?? ''));
    if (!Number.isFinite(expiresAt)) return [];
    return [{
      expiresAt,
      id: String(boost.id ?? ''),
      kind: String(boost.kind ?? ''),
      label: String(boost.label ?? ''),
      value: Math.max(0, integer(Number(boost.value))),
    }];
  });
}

export interface PassSyncResult {
  ok: boolean;
  offline: boolean;
  shopSynced: boolean;
  passSynced: boolean;
  error?: string;
}

function applyTierNonMonetaryReward(profile: Profile, tier: PassTierDef): number {
  let armorBonus = 0;
  if (tier.rewardKind === 'xp') {
    profile.xp = integer(profile.xp) + integer(Number(tier.rewardTarget));
  } else if (
    tier.rewardKind === 'skin' ||
    tier.rewardKind === 'outfit' ||
    tier.rewardKind === 'vehicle' ||
    tier.rewardKind === 'weapon'
  ) {
    const matching = SHOP_ITEMS.find((s) => s.kind === tier.rewardKind && s.target === tier.rewardTarget);
    if (matching) grantCollectionItem(profile, matching.id);
  } else if (tier.rewardKind === 'gear') {
    armorBonus = 30;
  }
  if (tier.boostKind === 'armor') {
    armorBonus = Math.max(armorBonus, tier.boostValue);
  }
  return armorBonus;
}

function lookupTierDef(monthKey: string, tierNum: number, providedTiers?: unknown): PassTierDef | undefined {
  if (Array.isArray(providedTiers)) {
    const found = (providedTiers as PassTierDef[]).find((t) => t && t.tier === tierNum);
    if (found) return found;
  }
  const catalog = buildLocalMonthlyPassTiers(monthKey);
  return catalog.find((t) => t.tier === tierNum);
}

/**
 * Applique un état de Pass renvoyé par le serveur au profil local.
 * BL-02 : le serveur fait foi pour les paliers ET la monnaie (`balanceBw`,
 * `passSpent`, `bwBonus`, XP et récompenses de collection des paliers
 * nouvellement découverts). Un état serveur plus ancien sans `balanceBw`
 * restaure l'argent des paliers retirés pour éviter tout déséquilibre.
 */
export function applyPassStateFromServer(
  profile: Profile,
  state: PassClaimServerState & { tiers?: unknown },
): void {
  const bw = ensureBwSave(profile);
  const monthChanged = typeof state.monthKey === 'string' && bw.passMonth !== state.monthKey;
  const monthKey = typeof state.monthKey === 'string' ? state.monthKey : (bw.passMonth ?? currentPassMonthKey());
  const prevClaimed = monthChanged ? [] : [...(bw.passClaimedTiers ?? [])];
  const prevSet = new Set(prevClaimed);

  if (monthChanged) {
    bw.passMonth = monthKey;
    bw.passClaimedTiers = [];
  }

  let nextClaimed = prevClaimed;
  if (Array.isArray(state.claimedTiers)) {
    nextClaimed = normaliserPaliersServeur(state.claimedTiers);
    bw.passClaimedTiers = nextClaimed;
  }
  if (Array.isArray(state.activeBoosts)) {
    bw.activeBoosts = normaliserBoostsServeur(state.activeBoosts);
  }

  const nextSet = new Set(nextClaimed);
  const newlyClaimed = nextClaimed.filter((t) => !prevSet.has(t));
  const reverted = prevClaimed.filter((t) => !nextSet.has(t));

  // Récompenses non monétaires des paliers nouvellement synchronisés depuis un autre appareil.
  for (const tierNum of newlyClaimed) {
    const def = (state.tier?.tier === tierNum ? state.tier : undefined) ?? lookupTierDef(monthKey, tierNum, state.tiers);
    if (!def) continue;
    applyTierNonMonetaryReward(profile, def);
  }

  const hasServerBalance = typeof state.balanceBw === 'number' && Number.isFinite(state.balanceBw);
  if (hasServerBalance) {
    // Aligne strictement `wallet(profile)` sur `state.balanceBw` sans perdre les achats boutique.
    const targetBalance = Math.max(0, Math.floor(state.balanceBw!));
    const currentLocal = wallet(profile);
    const diff = targetBalance - currentLocal;
    if (diff > 0) {
      profile.bwBonus = integer(profile.bwBonus) + diff;
    } else if (diff < 0) {
      bw.passSpent = integer(bw.passSpent) + (-diff);
    }
  } else {
    // Sans `balanceBw`, on réconcilie les deltas BW des paliers ajoutés ou retirés.
    for (const tierNum of newlyClaimed) {
      const def = (state.tier?.tier === tierNum ? state.tier : undefined) ?? lookupTierDef(monthKey, tierNum, state.tiers);
      if (!def) continue;
      const cost = Math.max(0, integer(Number(def.costBw ?? PASS_TIER_COST_BW)));
      bw.passSpent = integer(bw.passSpent) + cost;
      const rewardBw = def.rewardKind === 'bw' ? Math.max(0, integer(Number(def.rewardTarget))) : 0;
      if (rewardBw > 0) profile.bwBonus = integer(profile.bwBonus) + rewardBw;
    }
    for (const tierNum of reverted) {
      const def = lookupTierDef(monthKey, tierNum, state.tiers);
      if (!def) continue;
      const cost = Math.max(0, integer(Number(def.costBw ?? PASS_TIER_COST_BW)));
      bw.passSpent = Math.max(0, integer(bw.passSpent) - cost);
      const rewardBw = def.rewardKind === 'bw' ? Math.max(0, integer(Number(def.rewardTarget))) : 0;
      if (rewardBw > 0) profile.bwBonus = Math.max(0, integer(profile.bwBonus) - rewardBw);
    }
  }
}

/**
 * Applique localement un palier DÉJÀ débité par le serveur.
 *
 * Le débit et la récompense BW sont écrits en base par la transaction
 * serveur ; le profil local ne reçoit que leurs conséquences d'affichage
 * (`passSpent`, `bwBonus`) et les récompenses non monétaires (XP, collection,
 * armure), qui restent locales par décision produit.
 */
export function applyPassClaimToProfile(
  profile: Profile,
  state: PassClaimServerState,
): { armorBonus: number; message: string } {
  const tier = state.tier;
  const prevClaimed = new Set(profile.blackworld?.passClaimedTiers ?? []);
  applyPassStateFromServer(profile, state);
  if (!tier || state.alreadyClaimed) {
    return { armorBonus: 0, message: 'Ce palier est déjà débloqué sur ce compte.' };
  }

  let armorBonus = 0;
  // Si le palier n'était pas déjà connu localement, `applyPassStateFromServer` a
  // déjà crédité la collection/XP ; on calcule ici le bonus d'armure immédiat.
  if (prevClaimed.has(tier.tier)) {
    armorBonus = tier.rewardKind === 'gear' ? 30 : 0;
  } else {
    if (tier.rewardKind === 'gear') armorBonus = 30;
  }
  if (tier.boostKind === 'armor') {
    armorBonus = Math.max(armorBonus, tier.boostValue);
  }

  // Fallback si l'appelant n'a fourni ni `balanceBw` ni `claimedTiers`.
  if (!Array.isArray(state.claimedTiers) && typeof state.balanceBw !== 'number') {
    const bw = ensureBwSave(profile);
    const cost = Math.max(0, integer(Number(state.costBw ?? tier.costBw ?? PASS_TIER_COST_BW)));
    bw.passSpent = integer(bw.passSpent) + cost;
    const rewardBw = Math.max(0, integer(Number(state.rewardBw ?? 0)));
    if (rewardBw > 0) profile.bwBonus = integer(profile.bwBonus) + rewardBw;
    else armorBonus = Math.max(armorBonus, applyTierNonMonetaryReward(profile, tier));
  }

  return {
    armorBonus,
    message: `Étape #${tier.tier} débloquée : ${tier.rewardName} + ${tier.boostLabel} !`,
  };
}

/**
 * Réclame un palier côté serveur. Lève une erreur explicite si le serveur
 * refuse (solde insuffisant, séquence, réseau) : le client ne doit plus
 * avaler les réponses non-OK et afficher un « reçu » local imaginaire.
 */
export async function claimPassTierOnServer(
  tier: number,
): Promise<PassClaimServerState> {
  const res = await fetch('/api/blackline/pass', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tier }),
  });
  const data = await res.json().catch(() => null) as (PassClaimServerState & {
    error?: { message?: string };
    message?: string;
    ok?: boolean;
  }) | null;
  if (!res.ok || !data || data.ok === false) {
    const message =
      (typeof data?.error?.message === 'string' && data.error.message) ||
      (typeof data?.message === 'string' && data.message) ||
      `Le serveur a refusé le déblocage (HTTP ${res.status}).`;
    throw new Error(message);
  }
  return data;
}

/** Synchronise le catalogue boutique + le BlackWorld Pass avec le serveur Neon. */
export async function syncBlackworldShopAndPassFromServer(profile: Profile): Promise<PassSyncResult> {
  if (typeof fetch !== 'function') {
    return { ok: false, offline: true, shopSynced: false, passSynced: false, error: 'Mode hors ligne : données locales utilisées.' };
  }
  let shopSynced = false;
  let passSynced = false;
  let lastError: string | undefined;
  try {
    const [shopRes, passRes] = await Promise.all([
      fetch('/api/blackline/shop', { credentials: 'same-origin' }).catch((err) => {
        lastError = err instanceof Error ? err.message : 'Erreur réseau boutique';
        return null;
      }),
      fetch('/api/blackline/pass', { credentials: 'same-origin' }).catch((err) => {
        lastError = err instanceof Error ? err.message : 'Erreur réseau Pass';
        return null;
      }),
    ]);
    if (shopRes?.ok) {
      const data = await shopRes.json().catch(() => null);
      if (data && Array.isArray(data.items)) {
        mergeRemoteShopItems(data.items);
        saveRemoteShopCache(data.items);
        shopSynced = true;
      }
    } else if (shopRes) {
      lastError = `Boutique HTTP ${shopRes.status}`;
    }
    if (passRes?.ok) {
      const data = await passRes.json().catch(() => null) as PassClaimServerState & { tiers?: unknown } | null;
      if (data && typeof data.monthKey === 'string' && Array.isArray(data.tiers)) {
        remotePassMonth = data.monthKey;
        remotePassTiers = data.tiers as PassTierDef[];
        applyPassStateFromServer(profile, data);
        saveProfile(profile);
        passSynced = true;
      }
    } else if (passRes) {
      lastError = `Pass HTTP ${passRes.status}`;
    }
    return {
      ok: shopSynced && passSynced,
      offline: !shopSynced && !passSynced,
      shopSynced,
      passSynced,
      ...(lastError ? { error: lastError } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      shopSynced,
      passSynced,
      error: err instanceof Error ? err.message : 'Hors ligne : données locales utilisées.',
    };
  }
}
