/**
 * Logique pure (sans Three.js) des stocks de l'entrepôt, des colis et des contrats
 * de livraison BlackFreight.
 *
 * Gère :
 *  - L'état des 24 emplacements visibles sur les rayonnages de `port-hangar-1`
 *    (débités par les tournées joueur ET PNJ IA, réapprovisionnés progressivement) ;
 *  - Les contrats multi-colis typés (`standard`, `fragile`, `urgent`) avec
 *    destinations réelles de la ville ;
 *  - La machine à états complète d'un colis :
 *    `rack` (étagère) -> `held` (en main) -> `truck` (en soute) -> `held` -> `delivered`
 *    avec possibilité de pose temporaire au sol (`ground`) pour le combat.
 */

import type { DistrictId } from '../types.ts';
import {
  WAREHOUSE_HUB,
  type DeliveryDestinationSpec,
  type ParcelKind,
} from './truck-layout.ts';

export type ParcelStatus = 'rack' | 'held' | 'truck' | 'ground' | 'delivered';

export interface ParcelItem {
  id: string;
  contractId: string;
  kind: ParcelKind;
  label: string;
  skuCode: string;
  weightKg: number;
  destinationBuildingId: string;
  destinationName: string;
  district: DistrictId;
  categoryLabel: string;
  truckParkPose: { x: number; z: number; yaw: number };
  dropAnchor: { x: number; y: number; z: number; isInterior: boolean; label: string };
  entryPoint: { x: number; z: number };
  rackSlotIndex: number;
  status: ParcelStatus;
  integrity: number;
  truckId: string | null;
  cargoSlot: number | null;
  worldX: number;
  worldY: number;
  worldZ: number;
}

export interface DeliveryContract {
  id: string;
  title: string;
  tierLabel: string;
  parcels: ParcelItem[];
  rewardBw: number;
  rewardXp: number;
  districtRepBonus: number;
  timeLimitSec: number | null;
  elapsedSec: number;
  accepted: boolean;
  completed: boolean;
  lastDeliveredDistrict?: DistrictId;
}

export interface WarehouseRackSlot {
  index: number;
  rackName: 'A' | 'B' | 'C';
  kind: ParcelKind;
  x: number;
  y: number;
  z: number;
  occupied: boolean;
  parcelId: string | null;
}

export interface DeliveryRewardResult {
  parcel: ParcelItem;
  contractCompleted: boolean;
  bwEarned: number;
  xpEarned: number;
  repBonus: number;
  district: DistrictId;
  perfectBonus: boolean;
  onTimeBonus: boolean;
}

export interface LogisticsState {
  racks: WarehouseRackSlot[];
  availableContracts: DeliveryContract[];
  activeContract: DeliveryContract | null;
  heldParcelId: string | null;
  nextContractSeq: number;
  nextParcelSeq: number;
  restockTimerSec: number;
  totalDelivered: number;
  perfectDeliveries: number;
  totalEarnedBw: number;
}

const CONTRACT_TEMPLATES: readonly {
  title: string;
  tierLabel: string;
  kinds: readonly ParcelKind[];
  baseBw: number;
  baseXp: number;
  repBonus: number;
  timeLimitSec: number | null;
  preferNearPort?: boolean;
}[] = [
  {
    title: 'Tournée Locale Port-Aigue',
    tierLabel: 'Tournée courte · 2 colis',
    kinds: ['standard', 'standard'],
    baseBw: 260,
    baseXp: 90,
    repBonus: 4,
    timeLimitSec: null,
    preferNearPort: true,
  },
  {
    title: 'Circuit Commerces & Cafés',
    tierLabel: 'Multi-arrêts · 3 colis',
    kinds: ['standard', 'fragile', 'standard'],
    baseBw: 440,
    baseXp: 150,
    repBonus: 6,
    timeLimitSec: null,
  },
  {
    title: 'Fret Fragile Haute Précision',
    tierLabel: 'Verrerie & Tech · 3 colis',
    kinds: ['fragile', 'fragile', 'standard'],
    baseBw: 580,
    baseXp: 195,
    repBonus: 8,
    timeLimitSec: null,
  },
  {
    title: 'Convoi Express Prioritaire',
    tierLabel: 'Chronométré · 3 colis',
    kinds: ['urgent', 'fragile', 'urgent'],
    baseBw: 720,
    baseXp: 250,
    repBonus: 10,
    timeLimitSec: 340,
  },
];

const PARCEL_LABELS: Readonly<Record<ParcelKind, readonly string[]>> = {
  standard: ['Caisse Fournitures', 'Lot Emballages', 'Palette Ravitaillement', 'Carton Textile'],
  fragile: ['Matériel Optique (Fragile)', 'Équipement Labo (Fragile)', 'Verrerie Artisanale (Fragile)', 'Composants Sensibles'],
  urgent: ['Dépêche Prioritaire (Express)', 'Fret Médical (Express)', 'Pièces Critiques (Express)', 'Colis Scellé Urgent'],
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function findFreeRackSlot(racks: readonly WarehouseRackSlot[], kind: ParcelKind, forceOccupy = false): WarehouseRackSlot | null {
  // Cherche d'abord un slot libre de même type sur les étagères
  for (const r of racks) {
    if (r.kind === kind && !r.parcelId && (r.occupied || forceOccupy)) return r;
  }
  for (const r of racks) {
    if (!r.parcelId && (r.occupied || forceOccupy)) return r;
  }
  return null;
}

function pickDestinations(
  destinations: readonly DeliveryDestinationSpec[],
  count: number,
  seed: number,
  preferPort: boolean
): DeliveryDestinationSpec[] {
  if (destinations.length === 0) return [];
  const pool = preferPort
    ? [...destinations].sort((a, b) => (a.district === 'port_aigue' ? -1 : b.district === 'port_aigue' ? 1 : 0))
    : destinations;
  const chosen: DeliveryDestinationSpec[] = [];
  const usedIds = new Set<string>();
  const span = Math.min(pool.length, preferPort ? Math.max(8, Math.floor(pool.length * 0.4)) : pool.length);
  for (let i = 0; i < count * 3 && chosen.length < count; i++) {
    const idx = Math.abs(seed * 7 + i * 11) % span;
    const cand = pool[idx];
    if (!cand || usedIds.has(cand.id)) continue;
    usedIds.add(cand.id);
    chosen.push(cand);
  }
  while (chosen.length < count && pool.length > 0) {
    chosen.push(pool[chosen.length % pool.length]);
  }
  return chosen;
}

function createContractFromTemplate(
  tplIdx: number,
  seq: number,
  destinations: readonly DeliveryDestinationSpec[],
  racks: WarehouseRackSlot[]
): { contract: DeliveryContract; nextParcelOffset: number } {
  const tpl = CONTRACT_TEMPLATES[tplIdx % CONTRACT_TEMPLATES.length];
  const picks = pickDestinations(destinations, tpl.kinds.length, seq + tplIdx * 13, Boolean(tpl.preferNearPort));
  const contractId = `bf-ctr-${seq}`;
  const parcels: ParcelItem[] = [];
  let pSeq = seq * 10;

  for (let i = 0; i < tpl.kinds.length; i++) {
    const kind = tpl.kinds[i];
    const dest = picks[i % picks.length];
    if (!dest) continue;
    const slot = findFreeRackSlot(racks, kind, true) ?? racks[i % racks.length];
    if (slot) {
      slot.occupied = true;
    }
    const labels = PARCEL_LABELS[kind];
    const label = labels[(seq + i) % labels.length];
    parcels.push({
      id: `bf-pkg-${pSeq++}`,
      contractId,
      kind,
      label,
      skuCode: `BF-${100 + ((seq * 17 + i * 9) % 899)}`,
      weightKg: kind === 'standard' ? 320 : kind === 'fragile' ? 180 : 140,
      destinationBuildingId: dest.buildingId,
      destinationName: dest.buildingName,
      district: dest.district,
      categoryLabel: dest.categoryLabel,
      truckParkPose: dest.truckParkPose,
      dropAnchor: dest.dropAnchor,
      entryPoint: dest.entryPoint,
      rackSlotIndex: slot ? slot.index : i % WAREHOUSE_HUB.racks.length,
      status: 'rack',
      integrity: 100,
      truckId: null,
      cargoSlot: null,
      worldX: slot ? slot.x : WAREHOUSE_HUB.dispatchTerminal.x,
      worldY: slot ? slot.y : 0.46,
      worldZ: slot ? slot.z : WAREHOUSE_HUB.dispatchTerminal.z,
    });
  }

  return {
    contract: {
      id: contractId,
      title: tpl.title,
      tierLabel: tpl.tierLabel,
      parcels,
      rewardBw: tpl.baseBw,
      rewardXp: tpl.baseXp,
      districtRepBonus: tpl.repBonus,
      timeLimitSec: tpl.timeLimitSec,
      elapsedSec: 0,
      accepted: false,
      completed: false,
    },
    nextParcelOffset: pSeq,
  };
}

export function createLogisticsState(
  destinations: readonly DeliveryDestinationSpec[],
  seedStats?: { totalDelivered?: number; perfectDeliveries?: number; totalEarnedBw?: number }
): LogisticsState {
  // Stock initial visible à 20/24 colis sur les rayonnages de Port-Aigue
  const racks: WarehouseRackSlot[] = WAREHOUSE_HUB.racks.map((r, i) => ({
    ...r,
    occupied: i % 6 !== 5,
    parcelId: null,
  }));

  const availableContracts: DeliveryContract[] = [];
  let seq = 1;
  let nextParcelSeq = 100;
  for (let i = 0; i < CONTRACT_TEMPLATES.length; i++) {
    const built = createContractFromTemplate(i, seq++, destinations, racks);
    availableContracts.push(built.contract);
    nextParcelSeq = Math.max(nextParcelSeq, built.nextParcelOffset);
  }

  return {
    racks,
    availableContracts,
    activeContract: null,
    heldParcelId: null,
    nextContractSeq: seq,
    nextParcelSeq,
    restockTimerSec: 0,
    totalDelivered: seedStats?.totalDelivered ?? 0,
    perfectDeliveries: seedStats?.perfectDeliveries ?? 0,
    totalEarnedBw: seedStats?.totalEarnedBw ?? 0,
  };
}

export function getOccupiedRackCount(state: LogisticsState): number {
  let n = 0;
  for (const r of state.racks) {
    if (r.occupied) n++;
  }
  return n;
}

export function findParcelById(state: LogisticsState, parcelId: string | null): ParcelItem | null {
  if (!parcelId || !state.activeContract) return null;
  return state.activeContract.parcels.find((p) => p.id === parcelId) ?? null;
}

export function getTruckParcels(state: LogisticsState, truckId: string): ParcelItem[] {
  if (!state.activeContract) return [];
  return state.activeContract.parcels.filter((p) => p.status === 'truck' && p.truckId === truckId);
}

/** Retourne le prochain colis non livré prioritaire (en main -> en soute -> au sol -> sur étagère). */
export function getNextPendingParcel(state: LogisticsState): ParcelItem | null {
  const c = state.activeContract;
  if (!c) return null;
  return (
    c.parcels.find((p) => p.status === 'held') ??
    c.parcels.find((p) => p.status === 'truck') ??
    c.parcels.find((p) => p.status === 'ground') ??
    c.parcels.find((p) => p.status === 'rack') ??
    null
  );
}

/** Accepte un contrat depuis le terminal ou l'App Logistique et réserve ses emplacements de rayonnage. */
export function acceptContract(
  state: LogisticsState,
  contractId: string,
  destinations: readonly DeliveryDestinationSpec[]
): DeliveryContract | null {
  if (state.activeContract && !state.activeContract.completed) return null;
  const idx = state.availableContracts.findIndex((c) => c.id === contractId);
  if (idx < 0) return null;
  const chosen = state.availableContracts[idx];
  chosen.accepted = true;
  chosen.elapsedSec = 0;
  state.activeContract = chosen;

  // Assigne chaque colis à une case physique libre/occupée de rayonnage
  for (const p of chosen.parcels) {
    const slot =
      state.racks.find((r) => r.index === p.rackSlotIndex && !r.parcelId) ??
      findFreeRackSlot(state.racks, p.kind, true) ??
      state.racks[0];
    if (slot) {
      slot.occupied = true;
      slot.parcelId = p.id;
      p.rackSlotIndex = slot.index;
      p.worldX = slot.x;
      p.worldY = slot.y;
      p.worldZ = slot.z;
    }
  }

  // Renouvelle immédiatement l'offre dans le catalogue de l'entrepôt
  const replacement = createContractFromTemplate(idx, state.nextContractSeq++, destinations, state.racks);
  state.availableContracts[idx] = replacement.contract;
  return chosen;
}

/** Annule le contrat en cours (libère les étagères et vide la main). */
export function cancelActiveContract(state: LogisticsState): boolean {
  if (!state.activeContract) return false;
  for (const r of state.racks) {
    if (r.parcelId && state.activeContract.parcels.some((p) => p.id === r.parcelId)) {
      r.parcelId = null;
      // Libère aussi l'occupation : sans cela, les cases restaient « occupées »
      // visuellement et `getOccupiedRackCount` restait élevé après annulation.
      r.occupied = false;
    }
  }
  state.heldParcelId = null;
  state.activeContract = null;
  return true;
}

/** Prend un colis sur son étagère de l'entrepôt dans les mains du joueur. */
export function pickParcelFromRack(state: LogisticsState, parcelId: string): ParcelItem | null {
  if (state.heldParcelId || !state.activeContract) return null;
  const p = state.activeContract.parcels.find((x) => x.id === parcelId && x.status === 'rack');
  if (!p) return null;
  const slot = state.racks.find((r) => r.index === p.rackSlotIndex);
  if (slot) {
    slot.occupied = false;
    slot.parcelId = null;
  }
  p.status = 'held';
  state.heldParcelId = p.id;
  return p;
}

/** Charge le colis tenu en main dans une place libre de la soute du camion. */
export function loadHeldParcelIntoTruck(state: LogisticsState, truckId: string, maxSlots = 6): ParcelItem | null {
  const held = findParcelById(state, state.heldParcelId);
  if (!held || held.status !== 'held' || !state.activeContract) return null;
  const usedSlots = new Set(
    state.activeContract.parcels
      .filter((p) => p.status === 'truck' && p.truckId === truckId && p.cargoSlot !== null)
      .map((p) => p.cargoSlot as number)
  );
  let freeSlot = -1;
  for (let i = 0; i < maxSlots; i++) {
    if (!usedSlots.has(i)) {
      freeSlot = i;
      break;
    }
  }
  if (freeSlot < 0) return null;
  held.status = 'truck';
  held.truckId = truckId;
  held.cargoSlot = freeSlot;
  state.heldParcelId = null;
  return held;
}

/** Option de pré-chargement rapide au terminal du quai : transfère les colis d'étagère vers le camion garé. */
export function preloadContractIntoTruck(state: LogisticsState, truckId: string, maxSlots = 6): number {
  if (!state.activeContract) return 0;
  let moved = 0;
  for (const p of state.activeContract.parcels) {
    if (p.status !== 'rack') continue;
    const usedSlots = new Set(
      state.activeContract.parcels
        .filter((q) => q.status === 'truck' && q.truckId === truckId && q.cargoSlot !== null)
        .map((q) => q.cargoSlot as number)
    );
    let freeSlot = -1;
    for (let i = 0; i < maxSlots; i++) {
      if (!usedSlots.has(i)) {
        freeSlot = i;
        break;
      }
    }
    if (freeSlot < 0) break;
    const rackSlot = state.racks.find((r) => r.index === p.rackSlotIndex);
    if (rackSlot) {
      rackSlot.occupied = false;
      rackSlot.parcelId = null;
    }
    p.status = 'truck';
    p.truckId = truckId;
    p.cargoSlot = freeSlot;
    moved++;
  }
  return moved;
}

/** Prend un colis depuis la soute ouverte du camion dans les mains du joueur. */
export function takeParcelFromTruck(
  state: LogisticsState,
  truckId: string,
  preferredParcelId?: string
): ParcelItem | null {
  if (state.heldParcelId || !state.activeContract) return null;
  const inTruck = state.activeContract.parcels.filter((p) => p.status === 'truck' && p.truckId === truckId);
  if (inTruck.length === 0) return null;
  const chosen = (preferredParcelId ? inTruck.find((p) => p.id === preferredParcelId) : null) ?? inTruck[0];
  chosen.status = 'held';
  chosen.truckId = null;
  chosen.cargoSlot = null;
  state.heldParcelId = chosen.id;
  return chosen;
}

/** Pose temporairement le colis tenu au sol (ex. pour combattre dans un quartier hostile). */
export function dropHeldParcelAt(state: LogisticsState, x: number, y: number, z: number): ParcelItem | null {
  const held = findParcelById(state, state.heldParcelId);
  if (!held || held.status !== 'held') return null;
  held.status = 'ground';
  held.worldX = x;
  held.worldY = y;
  held.worldZ = z;
  state.heldParcelId = null;
  return held;
}

/** Ramasse un colis posé au sol. */
export function pickupGroundParcel(state: LogisticsState, parcelId: string): ParcelItem | null {
  if (state.heldParcelId || !state.activeContract) return null;
  const p = state.activeContract.parcels.find((x) => x.id === parcelId && x.status === 'ground');
  if (!p) return null;
  p.status = 'held';
  state.heldParcelId = p.id;
  return p;
}

/** Valide la livraison du colis tenu à sa destination. */
export function deliverHeldParcel(state: LogisticsState): DeliveryRewardResult | null {
  const held = findParcelById(state, state.heldParcelId);
  const c = state.activeContract;
  if (!held || held.status !== 'held' || !c) return null;

  held.status = 'delivered';
  state.heldParcelId = null;
  state.totalDelivered += 1;

  const intact = held.integrity >= 85;
  if (intact) state.perfectDeliveries += 1;
  const onTime = c.timeLimitSec === null || c.elapsedSec <= c.timeLimitSec;

  const perParcelBw = Math.round(c.rewardBw / Math.max(1, c.parcels.length));
  const integrityMul = held.kind === 'fragile' ? 0.5 + (held.integrity / 100) * 0.75 : 0.8 + (held.integrity / 100) * 0.25;
  const speedMul = held.kind === 'urgent' ? (onTime ? 1.35 : 0.7) : 1;
  let bwEarned = Math.max(40, Math.round(perParcelBw * integrityMul * speedMul));
  let xpEarned = Math.max(20, Math.round((c.rewardXp / Math.max(1, c.parcels.length)) * (intact ? 1.2 : 0.9)));

  const allDone = c.parcels.every((p) => p.status === 'delivered');
  if (allDone) {
    c.completed = true;
    // Prime de clôture de tournée complète
    bwEarned += 90;
    xpEarned += 45;
  }
  state.totalEarnedBw += bwEarned;

  return {
    parcel: held,
    contractCompleted: allDone,
    bwEarned,
    xpEarned,
    repBonus: Math.max(1, Math.round(c.districtRepBonus / Math.max(1, c.parcels.length))),
    district: held.district,
    perfectBonus: intact,
    onTimeBonus: onTime,
  };
}

/** Applique un choc physique (accident, freinage brutal, tir ennemi) aux colis en soute. */
export function applyCargoTransitShock(state: LogisticsState, truckId: string, shockG: number): number {
  if (!state.activeContract || shockG <= 0.15) return 0;
  let maxLoss = 0;
  for (const p of state.activeContract.parcels) {
    if (p.status !== 'truck' || p.truckId !== truckId) continue;
    const fragility = p.kind === 'fragile' ? 9.5 : p.kind === 'urgent' ? 4.2 : 2.0;
    const loss = shockG * fragility;
    p.integrity = clamp(p.integrity - loss, 5, 100);
    if (loss > maxLoss) maxLoss = loss;
  }
  return maxLoss;
}

/** Débite visuellement le stock lors du départ d'un camion PNJ IA (conserve un plancher de 4). */
export function consumeNpcWarehouseStock(state: LogisticsState, count = 1): number {
  let taken = 0;
  let totalOccupied = getOccupiedRackCount(state);
  for (const r of state.racks) {
    if (taken >= count || totalOccupied <= 4) break;
    if (r.occupied && !r.parcelId) {
      r.occupied = false;
      taken++;
      totalOccupied--;
    }
  }
  return taken;
}

/** Avance le réapprovisionnement de l'entrepôt et le chronomètre de tournée urgente. */
export function tickLogisticsState(state: LogisticsState, dt: number): void {
  if (state.activeContract && !state.activeContract.completed) {
    state.activeContract.elapsedSec += dt;
  }
  state.restockTimerSec += dt;
  if (state.restockTimerSec >= 18) {
    state.restockTimerSec = 0;
    for (const r of state.racks) {
      if (!r.occupied && !r.parcelId) {
        r.occupied = true;
        break;
      }
    }
  }
}

export function getCargoWeightKg(state: LogisticsState, truckId: string): number {
  if (!state.activeContract) return 0;
  let total = 0;
  for (const p of state.activeContract.parcels) {
    if (p.status === 'truck' && p.truckId === truckId) total += p.weightKg;
  }
  return total;
}

/**
 * Raccourci 1-clic pour les camions BlackFreight : accepte un contrat et
 * pré-charge immédiatement tous ses colis dans la soute du camion ciblé.
 */
export function acceptAndLoadContractForTruck(
  state: LogisticsState,
  contractId: string,
  truckId: string,
  destinations: readonly DeliveryDestinationSpec[]
): { contract: DeliveryContract; loadedCount: number } | null {
  const contract = acceptContract(state, contractId, destinations);
  if (!contract) return null;
  const loadedCount = preloadContractIntoTruck(state, truckId);
  return { contract, loadedCount };
}
