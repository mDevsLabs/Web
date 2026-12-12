/**
 * ============================================================================
 * ROUTINES QUOTIDIENNES, VIE SOCIALE & TACTIQUE DE COUVERT DES PNJ (PUR TS)
 * ============================================================================
 *
 * Zéro import Three.js (100 % découplé & testable) :
 *  - Routines civiles : marche sur trottoirs, visite intérieure de boutiques/cafés,
 *    lèche-vitrine face aux devantures, pause dans les places/parcs et discussions
 *    en petits groupes de 2 à 3 citoyens face à face ;
 *  - Refuge anti-fusillade : envoie les civils s'abriter À L'INTÉRIEUR du bâtiment
 *    visitable le plus proche ;
 *  - Couvert tactique (`findTacticalCover`) & contournement (`computeFlankPoint`)
 *    exploitant la grille spatiale `spatial.ts` (O(1)).
 */

import { circleBlocked, clamp, distance, visible } from '../math.ts';
import { nearBoxes } from '../spatial.ts';
import type { Prop, Vec2 } from '../types.ts';
import { COMMERCIAL_ARCHETYPES, type BuildingSpec } from './buildings-data.ts';
import type { BlackowlCityData } from './city-generator.ts';
import { BLACKOWL_HALF } from './districts.ts';
import { isInHarborWater } from './city-layout.ts';
import { isInTramCorridor } from './tram-layout.ts';
import type { NpcRole } from './npc-disposition.ts';

export type NpcActivity =
  | 'stroll_sidewalk'
  | 'city_commute'
  | 'visit_shop'
  | 'window_shop'
  | 'cafe_break'
  | 'deliver_parcel'
  | 'social_chat'
  | 'park_rest'
  | 'fountain_admire'
  | 'alley_stroll'
  | 'recreation_sport'
  | 'patrol_beat';

export interface NpcRoutineState {
  activity: NpcActivity;
  goal: Vec2;
  /** Point de passage intermédiaire (ex. devanture de boutique avant d'entrer). */
  approachGoal?: Vec2;
  pauseDuration: number;
  pauseUntil: number;
  arrived: boolean;
  partnerId?: number;
  buildingId?: string;
  lookAt?: Vec2;
}

export interface RoutinePeer {
  id: number;
  x: number;
  z: number;
  role: NpcRole;
  busy: boolean;
}

/** Choisit une routine réaliste adaptée au rôle du PNJ et au quartier environnant. */
export function pickNextRoutine(
  role: NpcRole,
  selfId: number,
  pos: Vec2,
  city: BlackowlCityData,
  rand: () => number,
  peers: readonly RoutinePeer[],
  wardrobe?: string,
  hourOfDay?: number
): NpcRoutineState {
  // ── 1. CITOYEN : déplacements sur toute la ville + vie quotidienne variée ──
  if (role === 'citizen') {
    const roll = rand();
    const isCourier = wardrobe === 'courier' || wardrobe === 'postal_worker';
    const isVendor = wardrobe === 'street_vendor' || wardrobe === 'market_seller';
    // Routines horaires : la nuit, les commerces sont fermés (moins de visites)
    // et les habitants se rabattent sur les promenades ; en soirée, les places
    // et parcs sont plus fréquentés.
    const night = hourOfDay !== undefined && (hourOfDay < 6 || hourOfDay >= 21);
    const evening = hourOfDay !== undefined && hourOfDay >= 17 && hourOfDay < 21;

    // Vendeurs de rue / marchands : stationnent volontiers près des places, kiosques et devantures animées
    if (isVendor && !night && roll < 0.65 && city.plazas.length > 0) {
      const nearPlazas = city.plazas.filter((pl) => distance(pos, pl) < 260);
      const pl = (nearPlazas.length ? nearPlazas : city.plazas)[Math.floor(rand() * (nearPlazas.length || city.plazas.length))];
      const ang = rand() * Math.PI * 2;
      const r = 4.5 + rand() * Math.max(3, Math.min(11, pl.w * 0.28));
      const gx = clamp(pl.x + Math.cos(ang) * r, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
      const gz = clamp(pl.z + Math.sin(ang) * r, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
      if (!isInTramCorridor(gx, gz, 0.7) && !circleBlocked({ x: gx, z: gz }, 0.52, city.map.props, 0, 1.63)) {
        return {
          activity: 'window_shop',
          goal: { x: gx, z: gz },
          pauseDuration: 8 + rand() * 7,
          pauseUntil: 0,
          arrived: false,
          lookAt: { x: pl.x, z: pl.z },
        };
      }
    }

    // Tournée de livraison PNJ vers les boutiques, restaurants, cliniques, hôtels et bureaux (< 280 m)
    if ((isCourier && roll < 0.78) || (!isCourier && roll < 0.04)) {
      const targets = city.buildings.filter(
        (b) => b.enterable && COMMERCIAL_ARCHETYPES.has(b.archetype) && b.archetype !== 'warehouse' && distance(pos, b) < 280
      );
      if (targets.length > 0) {
        const b = targets[Math.floor(rand() * targets.length)];
        const frontDoor = { x: b.x, z: b.z + b.d / 2 + 2.1 };
        const ix = b.x + Math.min(2.4, b.w * 0.16);
        const iz = b.z + Math.max(0.8, b.d * 0.14);
        if (!circleBlocked({ x: ix, z: iz }, 0.45, city.map.props)) {
          return {
            activity: 'deliver_parcel',
            goal: frontDoor,
            approachGoal: { x: ix, z: iz },
            pauseDuration: 3.4 + rand() * 2.5,
            pauseUntil: 0,
            arrived: false,
            buildingId: b.id,
            lookAt: { x: b.x + b.w * 0.16, z: b.z - b.d * 0.18 },
          };
        }
      }
    }

    // Discussion sociale brève avec un autre citoyen proche (10 % seulement pour garder un flux vivant)
    if (roll < 0.1) {
      const candidate = peers.find(
        (p) => p.id !== selfId && p.role === 'citizen' && !p.busy && distance(pos, p) < 16 && distance(pos, p) > 1.5
      );
      if (candidate) {
        const ang = Math.atan2(pos.z - candidate.z, pos.x - candidate.x);
        const gx = clamp(candidate.x + Math.cos(ang) * 1.75, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        const gz = clamp(candidate.z + Math.sin(ang) * 1.75, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        if (!isInTramCorridor(gx, gz, 0.7) && !circleBlocked({ x: gx, z: gz }, 0.52, city.map.props, 0, 1.63)) {
          return {
            activity: 'social_chat',
            goal: { x: gx, z: gz },
            pauseDuration: 5 + rand() * 5,
            pauseUntil: 0,
            arrived: false,
            partnerId: candidate.id,
            lookAt: { x: candidate.x, z: candidate.z },
          };
        }
      }
    }

    // Visite d'une boutique, boulangerie, café, cinéma ou resto dans toute la zone (< 280 m)
    if (!night && roll < 0.3) {
      const shops = city.buildings.filter(
        (b) => b.enterable && COMMERCIAL_ARCHETYPES.has(b.archetype) && distance(pos, b) < 280
      );
      if (shops.length > 0) {
        const b = shops[Math.floor(rand() * shops.length)];
        const isCafe = b.archetype === 'bakery_cafe' || b.archetype === 'restaurant';
        const frontDoor = { x: b.x, z: b.z + b.d / 2 + 2.3 };
        // Passe TOUJOURS par la devanture avant d'entrer afin de ne pas cogner le mur arrière
        if (rand() < 0.52) {
          const ix = b.x + (rand() - 0.5) * Math.min(2.6, b.w * 0.22);
          const iz = b.z + b.d * 0.18;
          if (!circleBlocked({ x: ix, z: iz }, 0.45, city.map.props)) {
            return {
              activity: isCafe ? 'cafe_break' : 'visit_shop',
              goal: frontDoor,
              approachGoal: { x: ix, z: iz },
              pauseDuration: 6 + rand() * 6,
              pauseUntil: 0,
              arrived: false,
              buildingId: b.id,
              lookAt: { x: b.x - b.w * 0.14, z: b.z - b.d * 0.24 },
            };
          }
        }
        return {
          activity: 'window_shop',
          goal: { x: b.x + (rand() - 0.5) * Math.min(3.8, b.w * 0.35), z: b.z + b.d / 2 + 2.3 },
          pauseDuration: 4 + rand() * 4,
          pauseUntil: 0,
          arrived: false,
          buildingId: b.id,
          lookAt: { x: b.x, z: b.z },
        };
      }
    }

    // Loisirs & terrains sportifs : coachs et habitants s'approchent des terrains pour observer / s'échauffer
    if ((wardrobe === 'coach' && roll < 0.72) || roll < 0.54) {
      const sportsZones = city.recreationZones.filter(
        (rz) => rz.kind !== 'courtyard_park' && rz.kind !== 'playground' && distance(pos, rz) < 300
      );
      if (sportsZones.length > 0) {
        const sp = sportsZones[Math.floor(rand() * sportsZones.length)];
        const sideSign = rand() < 0.5 ? 1 : -1;
        const gx = clamp(sp.x + (rand() - 0.5) * Math.min(8, sp.w * 0.4), -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        const gz = clamp(sp.z + sideSign * (sp.d * 0.5 + 1.2), -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
        if (!isInTramCorridor(gx, gz, 0.7) && !circleBlocked({ x: gx, z: gz }, 0.52, city.map.props, 0, 1.63)) {
          return {
            activity: 'recreation_sport',
            goal: { x: gx, z: gz },
            pauseDuration: 6 + rand() * 7,
            pauseUntil: 0,
            arrived: false,
            lookAt: { x: sp.x, z: sp.z },
          };
        }
      }
    }

    // Pause sur une place, fontaine ou allée végétale (jusqu'à 360 m)
    if (roll < (evening ? 0.6 : 0.48)) {
      const plazas = city.plazas.filter((pl) => distance(pos, pl) < 360);
      if (plazas.length > 0) {
        const pl = plazas[Math.floor(rand() * plazas.length)];
        const nearWater = pl.hasFountain && rand() < 0.55;
        const ang = rand() * Math.PI * 2;
        const r = nearWater ? 4.2 + rand() * 3.0 : 6.0 + rand() * 5.5;
        const gx = pl.x + Math.cos(ang) * r;
        const gz = pl.z + Math.sin(ang) * r;
        if (!isInTramCorridor(gx, gz, 0.7) && !circleBlocked({ x: gx, z: gz }, 0.52, city.map.props, 0, 1.63)) {
          return {
            activity: nearWater ? 'fountain_admire' : 'park_rest',
            goal: { x: gx, z: gz },
            pauseDuration: nearWater ? 6 + rand() * 6 : 5 + rand() * 5,
            pauseUntil: 0,
            arrived: false,
            lookAt: { x: pl.x, z: pl.z },
          };
        }
      }
      // Sinon promenade paisible dans un jardin d'îlot / allée végétale
      const parks = city.recreationZones.filter((rz) => rz.kind === 'courtyard_park' && distance(pos, rz) < 260);
      if (parks.length > 0) {
        const pk = parks[Math.floor(rand() * parks.length)];
        const gx = pk.x + (rand() - 0.5) * (pk.w * 0.5);
        const gz = pk.z + (rand() - 0.5) * (pk.d * 0.5);
        if (!isInTramCorridor(gx, gz, 0.7) && !circleBlocked({ x: gx, z: gz }, 0.52, city.map.props, 0, 1.63)) {
          return {
            activity: 'alley_stroll',
            goal: { x: gx, z: gz },
            pauseDuration: 4 + rand() * 5,
            pauseUntil: 0,
            arrived: false,
            lookAt: { x: pk.x, z: pk.z },
          };
        }
      }
    }
  }

  // ── 2. TRAJETS LONGUE DISTANCE INTER-ÎLOTS / INTER-QUARTIERS SUR TOUT BLACKOWL ──
  const longTrip = rand() < (role === 'citizen' ? 0.58 : 0.65);
  const minDist = longTrip ? 140 : 40;
  const maxDist = longTrip ? 560 : 220;
  const candidateNodes = city.navNodes.filter((n) => {
    const d = distance(pos, n);
    if (d < minDist || d > maxDist) return false;
    if (role === 'citizen') {
      return n.tag === 'sidewalk' || n.tag === 'plaza' || n.tag === 'shop_front' || n.tag === 'tram_platform' || n.tag === 'bus_stop';
    }
    return n.tag === 'sidewalk' || n.tag === 'plaza';
  });
  const chosen =
    candidateNodes.length > 0
      ? candidateNodes[Math.floor(rand() * candidateNodes.length)]
      : city.navNodes[Math.floor(rand() * city.navNodes.length)];

  return {
    activity: longTrip ? 'city_commute' : role === 'citizen' ? 'stroll_sidewalk' : 'patrol_beat',
    goal: { x: chosen.x, z: chosen.z },
    pauseDuration: longTrip ? 1.2 + rand() * 2.4 : role === 'citizen' ? 1.5 + rand() * 2.8 : 1.8 + rand() * 3.2,
    pauseUntil: 0,
    arrived: false,
  };
}

/**
 * Trouve un abri visitable parmi les bâtiments couverts proches en dispersant les civils par graine.
 */
export function findNearestShelter(
  pos: Vec2,
  buildings: readonly BuildingSpec[],
  maxDist = 90,
  seed = 0,
  isBlocked?: (x: number, z: number) => boolean
): Vec2 | null {
  const candidates: { b: BuildingSpec; d: number }[] = [];
  for (const b of buildings) {
    if (!b.enterable) continue;
    if (b.archetype === 'construction' || b.archetype === 'gas_station' || b.archetype === 'metro_station') continue;
    const d = distance(pos, b);
    if (d < maxDist) candidates.push({ b, d });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.d - b.d);
  const pick = candidates[Math.abs(seed) % Math.min(3, candidates.length)].b;
  const offX = ((Math.abs(seed * 7) % 5) - 2) * 0.65;
  const point = { x: pick.x + offX, z: pick.z + pick.d * 0.12 };
  // Un point d'abri dans un mur figerait le PNJ (but inatteignable) : on le
  // valide et on retombe sur le pas-de-porte, sinon sur aucun abri.
  if (isBlocked?.(point.x, point.z)) {
    const frontDoor = { x: pick.x, z: pick.z + pick.d / 2 + 1.2 };
    if (isBlocked(frontDoor.x, frontDoor.z)) return null;
    return frontDoor;
  }
  return point;
}

/**
 * Recherche un point de couvert tactique derrière un mur, une voiture garée, un conteneur
 * ou une barrière coupant la ligne de vue de la menace, sans chevaucher les positions occupées.
 */
export function findTacticalCover(
  npcPos: Vec2,
  threatPos: Vec2,
  props: Prop[],
  maxRadius = 22,
  occupiedPositions: readonly Vec2[] = []
): Vec2 | null {
  const candidates = nearBoxes(props, npcPos, maxRadius);
  const threatEye = { x: threatPos.x, y: 1.55, z: threatPos.z };
  let best: Vec2 | null = null;
  let bestScore = Infinity;

  for (const box of candidates) {
    if (box.solid === false || box.h < 1.05 || (box.y ?? 0) > 0.3) continue;
    if (box.w > 26 || box.d > 26) continue;
    const dx = box.x - threatPos.x;
    const dz = box.z - threatPos.z;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    const ux = dx / len;
    const uz = dz / len;
    const offset = Math.max(box.w, box.d) * 0.5 + 0.85;
    const cx = clamp(box.x + ux * offset, -BLACKOWL_HALF + 12, BLACKOWL_HALF - 12);
    const cz = clamp(box.z + uz * offset, -BLACKOWL_HALF + 12, BLACKOWL_HALF - 12);
    if (isInHarborWater(cx, cz, 2)) continue;
    if (occupiedPositions.some((o) => Math.hypot(o.x - cx, o.z - cz) < 4.2)) continue;
    const dToNpc = Math.hypot(cx - npcPos.x, cz - npcPos.z);
    if (dToNpc > maxRadius || dToNpc < 1.2) continue;
    if (circleBlocked({ x: cx, z: cz }, 0.45, props)) continue;
    const hidden = !visible({ x: cx, y: 1.15, z: cz }, threatEye, props);
    if (!hidden) continue;
    if (dToNpc < bestScore) {
      bestScore = dToNpc;
      best = { x: cx, z: cz };
    }
  }
  return best;
}

/**
 * Calcule un point de contournement latéral (flank) autour d'une cible en combat.
 */
export function computeFlankPoint(
  npcPos: Vec2,
  threatPos: Vec2,
  side: 1 | -1,
  props: Prop[],
  occupiedPositions: readonly Vec2[] = []
): Vec2 | null {
  const dx = npcPos.x - threatPos.x;
  const dz = npcPos.z - threatPos.z;
  const dist = Math.max(1, Math.hypot(dx, dz));
  const ux = dx / dist;
  const uz = dz / dist;
  const px = -uz * side;
  const pz = ux * side;
  const desiredRange = clamp(dist * 0.85, 11, 20);
  const fx = clamp(threatPos.x + ux * desiredRange * 0.6 + px * 11, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
  const fz = clamp(threatPos.z + uz * desiredRange * 0.6 + pz * 11, -BLACKOWL_HALF + 14, BLACKOWL_HALF - 14);
  if (isInHarborWater(fx, fz, 2)) return null;
  if (occupiedPositions.some((o) => Math.hypot(o.x - fx, o.z - fz) < 4.2)) return null;
  if (circleBlocked({ x: fx, z: fz }, 0.45, props)) return null;
  return { x: fx, z: fz };
}
