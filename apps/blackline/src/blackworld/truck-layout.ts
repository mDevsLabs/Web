/**
 * Réseau logistique et géométrie routière pure (sans Three.js) des camions de livraison.
 *
 * Modélise :
 *  - Le Hub Logistique BlackFreight 01 adossé à `port-hangar-1` (Port-Aigue, bloc 5,6)
 *    avec une Cour Logistique Ouest hors-plaza et 3 quais (2 camions joueur, 1 flux IA) ;
 *  - Le catalogue des destinations de livraison (boutiques, cafés, restaurants, cliniques,
 *    bureaux, hôtels, chantiers...) avec stationnement camion sûr hors tram/bus ;
 *  - Le calcul d'itinéraire routier orthogonal (avec ronds-points) pour l'assistance GPS [V]
 *    et les camions PNJ IA.
 */

import type { BuildingArchetype, DistrictId, Vec2 } from '../types.ts';
import type { BuildingSpec } from './buildings-data.ts';
import { isInBusStopZone } from './bus-layout.ts';
import { districtAt } from './districts.ts';
import { isInTramCorridor } from './tram-layout.ts';

export const TRUCK_GRID_AXES: readonly number[] = [-480, -360, -240, -120, 0, 120, 240, 360, 480];

export const TRUCK_LENGTH = 7.45;
export const TRUCK_WIDTH = 2.48;
export const TRUCK_HEIGHT = 3.15;
export const TRUCK_WHEELBASE = 4.35;
export const TRUCK_WHEEL_RADIUS = 0.46;
export const TRUCK_CAB_FLOOR_Y = 0.72;
export const TRUCK_BED_FLOOR_Y = 0.88;
export const TRUCK_MAX_CARGO_SLOTS = 6;
export const TRUCK_MAX_SPEED_MPS = 11.2; // ~40 km/h
export const TRUCK_REVERSE_SPEED_MPS = 4.0;

const ROUNDABOUT_CENTERS: readonly Vec2[] = [
  { x: -120, z: 0 },
  { x: 0, z: 0 },
  { x: 120, z: 0 },
];

export type ParcelKind = 'standard' | 'fragile' | 'urgent';

export interface WarehouseRackLayoutSpec {
  index: number;
  rackName: 'A' | 'B' | 'C';
  kind: ParcelKind;
  x: number;
  y: number;
  z: number;
}

export interface WarehouseDockSpec {
  id: 'dock-1' | 'dock-2' | 'dock-3';
  label: string;
  role: 'player' | 'npc';
  truckCode: string;
  parkPose: { x: number; z: number; yaw: number };
  loadPoint: { x: number; y: number; z: number };
}

export interface WarehouseHubSpec {
  id: 'port-hangar-1';
  name: string;
  district: DistrictId;
  buildingCenter: Vec2;
  /** Emprise totale de la cour et de son bateau charretier sur l'avenue Ouest x = 120. */
  yardBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Quai surélevé (h = 0.22 m <= 0.38 m) relié à la chaussée par rampes douces. */
  dockDeck: { x: number; z: number; w: number; d: number; h: number };
  /** Terminal d'expédition à l'intérieur de port-hangar-1. */
  dispatchTerminal: { x: number; y: number; z: number };
  /** Borne secondaire sur le quai extérieur pour gestion rapide des contrats. */
  dockTerminal: { x: number; y: number; z: number };
  docks: readonly WarehouseDockSpec[];
  racks: readonly WarehouseRackLayoutSpec[];
  exitWaypoint: Vec2;
  entryWaypoint: Vec2;
}

function buildWarehouseRacks(): WarehouseRackLayoutSpec[] {
  const out: WarehouseRackLayoutSpec[] = [];
  const levels = [0.46, 1.14, 1.82];
  // Travée A : Colis Standard (mur intérieur Ouest Nord de port-hangar-1)
  const zSlotsA = [260.4, 261.9, 263.4];
  let idx = 0;
  for (const lv of levels) {
    for (const z of zSlotsA) {
      if (out.length >= 8) break;
      out.push({ index: idx++, rackName: 'A', kind: 'standard', x: 171.2, y: lv, z });
    }
  }
  // Travée B : Colis Fragiles (mur intérieur Ouest Sud de port-hangar-1)
  const zSlotsB = [268.2, 269.7, 271.2];
  for (let b = 0; b < 8; b++) {
    const z = zSlotsB[b % zSlotsB.length];
    const lv = levels[Math.floor(b / zSlotsB.length) % levels.length];
    out.push({ index: idx++, rackName: 'B', kind: 'fragile', x: 171.2, y: lv, z });
  }
  // Travée C : Colis Express Urgents (mur intérieur Est Nord, hors palettes existantes)
  const zSlotsC = [260.2, 261.5, 262.8];
  for (let c = 0; c < 8; c++) {
    const z = zSlotsC[c % zSlotsC.length];
    const lv = levels[Math.floor(c / zSlotsC.length) % levels.length];
    out.push({ index: idx++, rackName: 'C', kind: 'urgent', x: 188.2, y: lv, z });
  }
  return out;
}

export const WAREHOUSE_HUB: WarehouseHubSpec = {
  id: 'port-hangar-1',
  name: 'HUB LOGISTIQUE BLACKFREIGHT 01',
  district: 'port_aigue',
  buildingCenter: { x: 180, z: 266 },
  // Bloc (5,6) [120..240] x [240..360] : quadrant NO entièrement libre hors plaza-port (x>=161) et port-resto (z>=327).
  yardBounds: { minX: 118, maxX: 164, minZ: 254, maxZ: 294 },
  dockDeck: { x: 157.0, z: 274.0, w: 5.6, d: 30.0, h: 0.22 },
  dispatchTerminal: { x: 174.5, y: 0, z: 270.2 },
  dockTerminal: { x: 158.6, y: 0.22, z: 274.0 },
  docks: [
    {
      id: 'dock-1',
      label: 'QUAI 01 · DÉPART',
      role: 'player',
      truckCode: 'BF-01',
      parkPose: { x: 149.7, z: 263.5, yaw: -Math.PI / 2 },
      loadPoint: { x: 154.2, y: 0.22, z: 263.5 },
    },
    {
      id: 'dock-2',
      label: 'QUAI 02 · RÉSERVE',
      role: 'player',
      truckCode: 'BF-02',
      parkPose: { x: 149.7, z: 273.5, yaw: -Math.PI / 2 },
      loadPoint: { x: 154.2, y: 0.22, z: 273.5 },
    },
    {
      id: 'dock-3',
      label: 'QUAI 03 · FLOTTE IA',
      role: 'npc',
      truckCode: 'IA-01',
      parkPose: { x: 149.7, z: 283.5, yaw: -Math.PI / 2 },
      loadPoint: { x: 154.2, y: 0.22, z: 283.5 },
    },
  ],
  racks: buildWarehouseRacks(),
  exitWaypoint: { x: 122.6, z: 283.5 },
  entryWaypoint: { x: 131.5, z: 283.5 },
};

/**
 * Retourne vrai si le point se trouve dans la cour logistique de Port-Aigue
 * ou devant son bateau charretier sur l'avenue Ouest (x = 120).
 * Utilisé par `city-layout.ts` pour éviter d'y planter lampadaires, arbres ou voitures garées.
 */
export function isInWarehouseZone(x: number, z: number, pad = 1.2): boolean {
  const b = WAREHOUSE_HUB.yardBounds;
  return x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad;
}

export const DELIVERY_ELIGIBLE_ARCHETYPES: ReadonlySet<BuildingArchetype> = new Set<BuildingArchetype>([
  'shop',
  'fashion_shop',
  'tech_store',
  'bakery_cafe',
  'restaurant',
  'pharmacy',
  'arcade_club',
  'armory',
  'hotel',
  'clinic',
  'office',
  'bank_bw',
  'cinema',
  'museum_library',
  'construction',
  'foundry_forge',
  'greenhouse',
  'cryo_lab',
  'police_hq',
  'fire_station',
  'hq_tower',
  'supermarket',
  'library',
  'town_hall',
  'auto_garage',
]);

const ARCHETYPE_CATEGORY_FR: Readonly<Partial<Record<BuildingArchetype, string>>> = {
  shop: 'Commerce',
  fashion_shop: 'Boutique Mode',
  tech_store: 'Magasin Tech',
  bakery_cafe: 'Boulangerie-Café',
  restaurant: 'Restaurant',
  pharmacy: 'Pharmacie',
  arcade_club: 'Club Arcade',
  armory: 'Armurerie',
  hotel: 'Hôtel',
  clinic: 'Clinique',
  office: 'Bureaux',
  bank_bw: 'Banque Centrale',
  cinema: 'Cinéma',
  museum_library: 'Musée & Archives',
  construction: 'Chantier',
  foundry_forge: 'Fonderie',
  greenhouse: 'Grande Serre',
  cryo_lab: 'Labo Cryo',
  police_hq: 'Poste Sécurité',
  fire_station: 'Caserne',
  hq_tower: 'Tour QG',
  supermarket: 'Supermarché',
  library: 'Bibliothèque',
  town_hall: 'Mairie',
  auto_garage: 'Garage Auto',
};

export interface DeliveryDestinationSpec {
  id: string;
  buildingId: string;
  buildingName: string;
  archetype: BuildingArchetype;
  district: DistrictId;
  categoryLabel: string;
  enterable: boolean;
  truckParkPose: { x: number; z: number; yaw: number };
  dropAnchor: { x: number; y: number; z: number; isInterior: boolean; label: string };
  entryPoint: Vec2;
}

function roadHalfWAt(coord: number): number {
  return Math.abs(coord) < 0.5 ? 7 : 5;
}

function isNearRoundabout(x: number, z: number, minRadius = 21): boolean {
  for (const rb of ROUNDABOUT_CENTERS) {
    if (Math.hypot(x - rb.x, z - rb.z) < minRadius) return true;
  }
  return false;
}

function isIntersectionBusy(x: number, z: number): boolean {
  for (const ax of TRUCK_GRID_AXES) {
    if (Math.abs(x - ax) < 13 && Math.abs(z - ax) < 13) return true;
  }
  return false;
}

function snapNearestAxis(v: number): number {
  let best = TRUCK_GRID_AXES[0];
  let bestD = Infinity;
  for (const ax of TRUCK_GRID_AXES) {
    const d = Math.abs(v - ax);
    if (d < bestD) {
      bestD = d;
      best = ax;
    }
  }
  return best;
}

function isSafeParkPose(x: number, z: number): boolean {
  if (Math.abs(x) > 486 || Math.abs(z) > 486) return false;
  if (isNearRoundabout(x, z, 22)) return false;
  if (isInTramCorridor(x, z, 2.2)) return false;
  if (isInBusStopZone(x, z, 2.0)) return false;
  if (isInWarehouseZone(x, z, 2.0)) return false;
  // Éviter le plein milieu d'un carrefour (distance minimale depuis les croisements)
  for (const gx of TRUCK_GRID_AXES) {
    if (Math.abs(x - gx) < 12) {
      for (const gz of TRUCK_GRID_AXES) {
        if (Math.abs(z - gz) < 12) return false;
      }
    }
  }
  return true;
}

function findSafeTruckParkPose(b: BuildingSpec): { x: number; z: number; yaw: number } {
  const frontZ = b.z + b.d / 2;
  const ax = snapNearestAxis(b.x);
  const az = snapNearestAxis(frontZ);
  const candidates: { axis: 'x' | 'z'; roadCoord: number; along: number }[] = [];

  if (Math.abs(frontZ - az) <= Math.abs(b.x - ax) + 10) {
    candidates.push({ axis: 'x', roadCoord: az, along: b.x });
    candidates.push({ axis: 'z', roadCoord: ax, along: b.z });
  } else {
    candidates.push({ axis: 'z', roadCoord: ax, along: b.z });
    candidates.push({ axis: 'x', roadCoord: az, along: b.x });
  }

  for (const c of candidates) {
    const hw = roadHalfWAt(c.roadCoord);
    const laneOffset = hw - 1.55;
    for (const shift of [0, -14, 14, -24, 24, -34, 34]) {
      const along = Math.max(-462, Math.min(462, c.along + shift));
      if (c.axis === 'x') {
        const dir = b.z < c.roadCoord ? -1 : 1; // Stationne côté bâtiment (sens droit)
        const px = along;
        const pz = c.roadCoord + (dir > 0 ? laneOffset : -laneOffset);
        const yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        if (isSafeParkPose(px, pz)) return { x: px, z: pz, yaw };
      } else {
        const dir = b.x < c.roadCoord ? 1 : -1;
        const px = c.roadCoord + (dir > 0 ? -laneOffset : laneOffset);
        const pz = along;
        const yaw = dir > 0 ? 0 : Math.PI;
        if (isSafeParkPose(px, pz)) return { x: px, z: pz, yaw };
      }
    }
  }

  // Repli sûr le plus proche sur la rue au Sud/Nord du bâtiment
  return { x: Math.max(-460, Math.min(460, b.x)), z: az + 3.4, yaw: Math.PI / 2 };
}

/** Construit la liste déterministe des points de livraison desservis par les camions et PNJ. */
export function buildDeliveryDestinations(buildings: readonly BuildingSpec[]): DeliveryDestinationSpec[] {
  const dests: DeliveryDestinationSpec[] = [];
  for (const b of buildings) {
    if (b.id === WAREHOUSE_HUB.id || b.archetype === 'player_house') continue;
    if (!DELIVERY_ELIGIBLE_ARCHETYPES.has(b.archetype)) continue;

    const categoryLabel = ARCHETYPE_CATEGORY_FR[b.archetype] ?? 'Bâtiment';
    const park = findSafeTruckParkPose(b);
    const entryPoint = { x: b.x, z: b.z + b.d / 2 + 1.8 };
    const dropAnchor = b.enterable
      ? {
          // À droite de l'allée d'entrée intérieure, hors du comptoir gauche (x - w*0.18)
          x: b.x + b.w * 0.16,
          y: 0,
          z: b.z + Math.max(0.8, b.d * 0.14),
          isInterior: true,
          label: `Comptoir réception · ${b.name}`,
        }
      : {
          x: b.x + Math.min(2.2, b.w * 0.18),
          y: 0,
          z: b.z + b.d / 2 + 1.35,
          isInterior: false,
          label: `Sas de livraison · ${b.name}`,
        };

    dests.push({
      id: b.id,
      buildingId: b.id,
      buildingName: b.name,
      archetype: b.archetype,
      district: b.district,
      categoryLabel,
      enterable: Boolean(b.enterable),
      truckParkPose: park,
      dropAnchor,
      entryPoint,
    });
  }
  return dests;
}

export interface LogisticsNetworkData {
  hub: WarehouseHubSpec;
  destinations: DeliveryDestinationSpec[];
}

export function createLogisticsNetwork(buildings: readonly BuildingSpec[]): LogisticsNetworkData {
  return {
    hub: WAREHOUSE_HUB,
    destinations: buildDeliveryDestinations(buildings),
  };
}

/** Retourne la limitation réglementaire (km/h) adaptée aux poids lourds en ville. */
export function truckSpeedLimitAt(x: number, z: number): number {
  if (isInWarehouseZone(x, z, 2.5)) return 25;
  if (Math.abs(x) < 12 || Math.abs(z) < 12) return 55;
  return 50;
}

function laneOffsetForSegment(ax: number, az: number, bx: number, bz: number): { ox: number; oz: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  // Normale à droite dans le plan (X, Z) : (-uz, ux)
  const onCentral = (Math.abs(ux) < 0.5 && Math.abs(ax) < 0.5) || (Math.abs(uz) < 0.5 && Math.abs(az) < 0.5);
  const off = onCentral ? 3.85 : 2.55;
  return { ox: -uz * off, oz: ux * off };
}

function snapPointToRoadNode(p: Vec2): { ix: number; iz: number; roadPoint: Vec2 } {
  let bestDist = Infinity;
  let bestPoint: Vec2 = { x: 120, z: 240 };
  let bestIx = 5;
  let bestIz = 6;

  // Projete sur l'axe X ou Z le plus proche puis repère le carrefour voisin
  const nearX = snapNearestAxis(p.x);
  const nearZ = snapNearestAxis(p.z);
  const dx = Math.abs(p.x - nearX);
  const dz = Math.abs(p.z - nearZ);

  if (dx <= dz) {
    const roadZ = Math.max(-480, Math.min(480, p.z));
    bestPoint = { x: nearX, z: roadZ };
    bestIx = TRUCK_GRID_AXES.indexOf(nearX);
    bestIz = TRUCK_GRID_AXES.indexOf(nearZ);
    bestDist = dx;
  } else {
    const roadX = Math.max(-480, Math.min(480, p.x));
    bestPoint = { x: roadX, z: nearZ };
    bestIx = TRUCK_GRID_AXES.indexOf(nearX);
    bestIz = TRUCK_GRID_AXES.indexOf(nearZ);
    bestDist = dz;
  }

  void bestDist;
  return {
    ix: Math.max(0, bestIx),
    iz: Math.max(0, bestIz),
    roadPoint: bestPoint,
  };
}

/**
 * Calcule une polyline routière propre sur la grille des axes principaux (`GRID_AXES`),
 * avec décalage sur la voie de droite et contournement des ronds-points.
 * Utilisée par l'assistance GPS Pure-Pursuit [V], les camions PNJ IA et les cartes HUD.
 */
export function computeTruckRoutePoints(from: Vec2, to: Vec2): Vec2[] {
  const startInYard = isInWarehouseZone(from.x, from.z, 2);
  const startSnap = snapPointToRoadNode(startInYard ? WAREHOUSE_HUB.exitWaypoint : from);
  const endSnap = snapPointToRoadNode(isInWarehouseZone(to.x, to.z, 2) ? WAREHOUSE_HUB.entryWaypoint : to);

  const n = TRUCK_GRID_AXES.length; // 9x9 carrefours
  const total = n * n;
  const dist = new Float64Array(total).fill(Infinity);
  const prev = new Int32Array(total).fill(-1);
  const visited = new Uint8Array(total);

  const startIdx = startSnap.iz * n + startSnap.ix;
  const goalIdx = endSnap.iz * n + endSnap.ix;
  dist[startIdx] = 0;

  for (let step = 0; step < total; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < total; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u < 0 || u === goalIdx) break;
    visited[u] = 1;

    const ux = u % n;
    const uz = Math.floor(u / n);
    const parent = prev[u];
    const px = parent >= 0 ? parent % n : -1;
    const pz = parent >= 0 ? Math.floor(parent / n) : -1;

    const neighbors: [number, number][] = [
      [ux + 1, uz],
      [ux - 1, uz],
      [ux, uz + 1],
      [ux, uz - 1],
    ];
    for (const [vx, vz] of neighbors) {
      if (vx < 0 || vx >= n || vz < 0 || vz >= n) continue;
      const v = vz * n + vx;
      if (visited[v]) continue;
      // Pénalité légère sur changement de direction pour privilégier les lignes droites fluides
      const turned = parent >= 0 && (vx - ux !== ux - px || vz - uz !== uz - pz);
      const stepCost = 120 + (turned ? 18 : 0);
      const alt = dist[u] + stepCost;
      if (alt < dist[v]) {
        dist[v] = alt;
        prev[v] = u;
      }
    }
  }

  const nodeChain: Vec2[] = [];
  let cur = goalIdx;
  while (cur >= 0) {
    const cx = cur % n;
    const cz = Math.floor(cur / n);
    nodeChain.push({ x: TRUCK_GRID_AXES[cx], z: TRUCK_GRID_AXES[cz] });
    if (cur === startIdx) break;
    cur = prev[cur];
  }
  nodeChain.reverse();

  // Chaîne brute : départ -> insertion axe -> carrefours -> projection destination -> cible
  const rawWaypoints: Vec2[] = [from];
  if (startInYard) rawWaypoints.push(WAREHOUSE_HUB.exitWaypoint);
  rawWaypoints.push(startSnap.roadPoint);

  for (const pt of nodeChain) {
    const last = rawWaypoints[rawWaypoints.length - 1];
    if (Math.hypot(pt.x - last.x, pt.z - last.z) > 3.5) {
      rawWaypoints.push(pt);
    }
  }
  const lastNode = rawWaypoints[rawWaypoints.length - 1];
  if (Math.hypot(endSnap.roadPoint.x - lastNode.x, endSnap.roadPoint.z - lastNode.z) > 3.5) {
    rawWaypoints.push(endSnap.roadPoint);
  }
  if (isInWarehouseZone(to.x, to.z, 2)) {
    rawWaypoints.push(WAREHOUSE_HUB.entryWaypoint);
  }
  rawWaypoints.push(to);

  // Décalage voie de droite sur les segments routiers + échantillonnage dense (3.5 m)
  const dense: Vec2[] = [];
  const pushPt = (p: Vec2) => {
    const prevP = dense[dense.length - 1];
    if (!prevP || Math.hypot(p.x - prevP.x, p.z - prevP.z) > 0.8) dense.push(p);
  };

  for (let i = 0; i < rawWaypoints.length - 1; i++) {
    const a = rawWaypoints[i];
    const b = rawWaypoints[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen < 0.5) continue;

    const onRoad =
      !isInWarehouseZone(a.x, a.z, 1) &&
      !isInWarehouseZone(b.x, b.z, 1) &&
      (Math.abs(a.x - b.x) < 1.5 || Math.abs(a.z - b.z) < 1.5);
    const offset = onRoad ? laneOffsetForSegment(a.x, a.z, b.x, b.z) : { ox: 0, oz: 0 };

    const steps = Math.max(2, Math.ceil(segLen / 3.5));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      let px = a.x + (b.x - a.x) * t + offset.ox;
      let pz = a.z + (b.z - a.z) * t + offset.oz;

      // Écarte doucement la trajectoire autour de l'îlot central des ronds-points
      for (const rb of ROUNDABOUT_CENTERS) {
        const dx = px - rb.x;
        const dz = pz - rb.z;
        const d = Math.hypot(dx, dz);
        if (d < 6.4 && d > 0.05) {
          const pushR = 6.4;
          px = rb.x + (dx / d) * pushR;
          pz = rb.z + (dz / d) * pushR;
        }
      }
      pushPt({ x: px, z: pz });
    }
  }
  pushPt(to);
  return dense;
}

export function computeRouteLength(points: readonly Vec2[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  return len;
}

/** Projete une position (x, z) sur une polyline GPS et retourne l'abscisse s + écart latéral. */
export function projectPointOnTruckRoute(
  points: readonly Vec2[],
  x: number,
  z: number
): { s: number; dist: number; point: Vec2 } {
  if (points.length === 0) return { s: 0, dist: 0, point: { x, z } };
  if (points.length === 1) return { s: 0, dist: Math.hypot(x - points[0].x, z - points[0].z), point: points[0] };

  let bestS = 0;
  let bestDist = Infinity;
  let bestPoint = points[0];
  let accS = 0;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const segLenSq = vx * vx + vz * vz;
    const segLen = Math.sqrt(segLenSq);
    if (segLen > 1e-4) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / segLenSq));
      const px = a.x + vx * t;
      const pz = a.z + vz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestDist) {
        bestDist = d;
        bestS = accS + t * segLen;
        bestPoint = { x: px, z: pz };
      }
    }
    accS += segLen;
  }

  return { s: bestS, dist: bestDist, point: bestPoint };
}

/** Échantillonne une position et un cap tangent le long d'une polyline GPS à l'abscisse s. */
export function sampleTruckRouteAt(
  points: readonly Vec2[],
  s: number
): { x: number; z: number; yaw: number; done: boolean } {
  if (points.length === 0) return { x: 0, z: 0, yaw: 0, done: true };
  if (points.length === 1) return { x: points[0].x, z: points[0].z, yaw: 0, done: true };

  let rem = Math.max(0, s);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    if (rem <= len || i === points.length - 1) {
      const t = Math.min(1, rem / len);
      return {
        x: a.x + dx * t,
        z: a.z + dz * t,
        yaw: Math.atan2(dx, dz),
        done: i === points.length - 1 && t >= 0.99,
      };
    }
    rem -= len;
  }
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  return {
    x: last.x,
    z: last.z,
    yaw: Math.atan2(last.x - prev.x, last.z - prev.z),
    done: true,
  };
}

/** Aide d'étiquetage district pour l'interface et les tests. */
export function districtNameAt(x: number, z: number): string {
  const id = districtAt(x, z);
  return id;
}

export function hasIntersectionNear(x: number, z: number): boolean {
  return isIntersectionBusy(x, z);
}
