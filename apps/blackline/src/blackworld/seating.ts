/**
 * ============================================================================
 * SYSTÈME D'ASSISE DE BLACKOWL (BANCS, TERRASSES, CINÉMA, CANAPÉS, ABRIBUS)
 * ============================================================================
 *
 * Module pur TypeScript (ZÉRO import Three.js) :
 *  - Recense toutes les places assises praticables de la ville (bancs publics,
 *    chaises de terrasse, bancs d'abribus, fauteuils de cinéma, canapés de
 *    lobby/résidences, bancs d'attente de cliniques/banques/métros et chaises
 *    de cafés/restaurants) ;
 *  - Fournit la détection du siège le plus proche et le bornage naturel de la
 *    caméra en position assise.
 */

import type { Prop, Vec3 } from '../types.ts';
import type { BuildingSpec } from './buildings-data.ts';
import { BUS_BULB_HEIGHT, type BusNetworkData } from './bus-layout.ts';
import type { RecreationZone } from './city-layout.ts';
import type { MetroNetworkData } from './metro-layout.ts';
import { PLATFORM_HEIGHT, type TramNetworkData } from './tram-layout.ts';

export type SeatKind =
  | 'bench'
  | 'terrace_chair'
  | 'bus_stop_bench'
  | 'cinema_seat'
  | 'sofa'
  | 'waiting_bench'
  | 'cafe_chair';

export interface SeatSpot {
  id: string;
  label: string;
  kind: SeatKind;
  x: number;
  y: number;
  z: number;
  /** Orientation caméra (convention joueur : regarder vers +Z = Math.PI, -Z = 0). */
  facingYaw: number;
  /** Hauteur de l'assise par rapport à `y` (m). */
  seatHeight: number;
  /** Point de sortie dégagé devant le siège pour se relever sans bloquer. */
  exitX: number;
  exitZ: number;
}

function normAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Contraint le yaw caméra autour de l'orientation frontale du siège (`±maxHalfArc`),
 * permettant de regarder librement sur les côtés sans traverser le dossier.
 */
export function clampSeatedYaw(yaw: number, facingYaw: number, maxHalfArc = 1.95): number {
  const diff = normAngle(yaw - facingYaw);
  if (Math.abs(diff) <= maxHalfArc) return yaw;
  return facingYaw + Math.sign(diff) * maxHalfArc;
}

/**
 * Construit le catalogue complet des places assises de Blackowl (extérieur + intérieurs).
 */
export function buildCitySeats(
  props: readonly Prop[],
  buildings: readonly BuildingSpec[],
  recreationZones: readonly RecreationZone[]
): SeatSpot[] {
  const seats: SeatSpot[] = [];
  let seq = 1;

  const addBenchPair = (x: number, z: number, rotY: number, label: string, y = 0) => {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    // Direction avant du banc (vers où regarde la personne assise) = (sin(rotY), cos(rotY))
    const fx = sin;
    const fz = cos;
    const facingYaw = normAngle(rotY + Math.PI);
    for (const lx of [-0.52, 0.52]) {
      const sx = Math.round((x + lx * cos + 0.08 * sin) * 100) / 100;
      const sz = Math.round((z - lx * sin + 0.08 * cos) * 100) / 100;
      seats.push({
        id: `seat-bench-${seq++}`,
        label,
        kind: 'bench',
        x: sx,
        y,
        z: sz,
        facingYaw,
        seatHeight: 0.46,
        exitX: Math.round((sx + fx * 0.85) * 100) / 100,
        exitZ: Math.round((sz + fz * 0.85) * 100) / 100,
      });
    }
  };

  // 1. Mobilier urbain (bancs publics, chaises de terrasse, bancs d'abribus)
  for (const p of props) {
    if (p.kind === 'bench') {
      addBenchPair(p.x, p.z, p.rotY ?? 0, 'BANC PUBLIC', p.y ?? 0);
      continue;
    }
    if (p.kind === 'bus_stop') {
      const ry = p.rotY ?? 0;
      const fx = Math.sin(ry);
      const fz = Math.cos(ry);
      const sx = Math.round((p.x - fx * 0.12) * 100) / 100;
      const sz = Math.round((p.z - fz * 0.12) * 100) / 100;
      seats.push({
        id: `seat-bus-${seq++}`,
        label: 'BANC D’ABRIBUS',
        kind: 'bus_stop_bench',
        x: sx,
        y: p.y ?? 0,
        z: sz,
        facingYaw: normAngle(ry + Math.PI),
        seatHeight: 0.48,
        exitX: Math.round((sx + fx * 0.95) * 100) / 100,
        exitZ: Math.round((sz + fz * 0.95) * 100) / 100,
      });
      continue;
    }
    if (p.kind === 'terrace') {
      // 2 chaises bistro de part et d'autre de la table de terrasse
      for (const side of [-1, 1]) {
        const sx = Math.round((p.x + side * 0.62) * 100) / 100;
        const sz = Math.round(p.z * 100) / 100;
        // Regarde vers la table au centre de la terrasse (side=-1 -> +X -> yaw=-PI/2 ; side=1 -> -X -> yaw=PI/2)
        const facingYaw = side < 0 ? -Math.PI / 2 : Math.PI / 2;
        seats.push({
          id: `seat-terrace-${seq++}`,
          label: 'CHAISE DE TERRASSE',
          kind: 'terrace_chair',
          x: sx,
          y: p.y ?? 0,
          z: sz,
          facingYaw,
          seatHeight: 0.46,
          exitX: Math.round((sx + side * 0.45) * 100) / 100,
          exitZ: Math.round((sz + 0.72) * 100) / 100,
        });
      }
    }
  }

  // 2. Assises intérieures dans les bâtiments visitables (cinémas, hôtels, cafés, cliniques, banques, métros)
  for (const b of buildings) {
    if (!b.enterable) continue;
    const hw = b.w / 2;
    const hd = b.d / 2;

    if (b.archetype === 'player_house') {
      // Places assises dédiées dans la villa : canapé, table cuisine, bureau, balcon & patio extérieur
      seats.push(
        {
          id: `seat-villa-sofa-${seq++}`,
          label: 'CANAPÉ DU SALON · VILLA',
          kind: 'sofa',
          x: 77.3,
          y: 0.08,
          z: 88.55,
          facingYaw: 0,
          seatHeight: 0.45,
          exitX: 77.3,
          exitZ: 87.6,
        },
        {
          id: `seat-villa-dining-n-${seq++}`,
          label: 'TABLE REPAS · CUISINE',
          kind: 'cafe_chair',
          x: 76.1,
          y: 0.08,
          z: 80.1,
          facingYaw: Math.PI,
          seatHeight: 0.46,
          exitX: 76.1,
          exitZ: 79.4,
        },
        {
          id: `seat-villa-dining-s-${seq++}`,
          label: 'TABLE REPAS · CUISINE',
          kind: 'cafe_chair',
          x: 77.5,
          y: 0.08,
          z: 82.3,
          facingYaw: 0,
          seatHeight: 0.46,
          exitX: 77.5,
          exitZ: 82.9,
        },
        {
          id: `seat-villa-bureau-${seq++}`,
          label: 'FAUTEUIL PC · BUREAU',
          kind: 'cafe_chair',
          x: 85.8,
          y: 3.6,
          z: 88.7,
          facingYaw: Math.PI / 2,
          seatHeight: 0.46,
          exitX: 86.7,
          exitZ: 88.7,
        },
        {
          id: `seat-villa-balcon-${seq++}`,
          label: 'TRANSAT · BALCON VILLA',
          kind: 'terrace_chair',
          x: 84.5,
          y: 3.6,
          z: 92.65,
          facingYaw: Math.PI,
          seatHeight: 0.42,
          exitX: 86.0,
          exitZ: 92.65,
        },
        {
          id: `seat-villa-patio-n-${seq++}`,
          label: 'CHAISE TERRASSE · VILLA',
          kind: 'terrace_chair',
          x: 77.7,
          y: 0.08,
          z: 95.3,
          facingYaw: Math.PI,
          seatHeight: 0.46,
          exitX: 77.7,
          exitZ: 94.4,
        },
        {
          id: `seat-villa-patio-s-${seq++}`,
          label: 'CHAISE TERRASSE · VILLA',
          kind: 'terrace_chair',
          x: 79.5,
          y: 0.08,
          z: 97.5,
          facingYaw: 0,
          seatHeight: 0.46,
          exitX: 79.5,
          exitZ: 98.4,
        }
      );
      continue;
    }

    if (b.archetype === 'cinema') {
      // Fauteuils rouges orientés vers l'écran au fond (-Z -> facingYaw = 0)
      for (const rz of [-1.2, 0.8]) {
        for (const rx of [-3.2, -1.1, 1.1, 3.2]) {
          if (Math.abs(rx) > hw - 1.6) continue;
          seats.push({
            id: `seat-cinema-${b.id}-${seq++}`,
            label: `FAUTEUIL · ${b.name}`,
            kind: 'cinema_seat',
            x: Math.round((b.x + rx) * 100) / 100,
            y: 0.08,
            z: Math.round((b.z + rz) * 100) / 100,
            facingYaw: 0,
            seatHeight: 0.48,
            exitX: Math.round((b.x + rx) * 100) / 100,
            exitZ: Math.round((b.z + rz + 0.85) * 100) / 100,
          });
        }
      }
      continue;
    }

    if (b.archetype === 'hotel' || b.archetype === 'residential' || b.archetype === 'hq_tower') {
      const sx = Math.round((b.x - Math.min(hw - 2.2, 4.4)) * 100) / 100;
      const sz = Math.round((b.z + Math.min(hd - 2.6, 2.2)) * 100) / 100;
      seats.push({
        id: `seat-sofa-${b.id}-${seq++}`,
        label: `CANAPÉ · ${b.name}`,
        kind: 'sofa',
        x: sx,
        y: 0.08,
        z: sz,
        facingYaw: -Math.PI / 2,
        seatHeight: 0.45,
        exitX: Math.round((sx + 1.05) * 100) / 100,
        exitZ: sz,
      });
      continue;
    }

    if (b.archetype === 'bakery_cafe' || b.archetype === 'restaurant') {
      for (const side of [-1, 1]) {
        const sx = Math.round((b.x + side * Math.min(hw - 2.3, 3.4)) * 100) / 100;
        const sz = Math.round((b.z + 0.6) * 100) / 100;
        seats.push({
          id: `seat-cafe-${b.id}-${seq++}`,
          label: `TABLE · ${b.name}`,
          kind: 'cafe_chair',
          x: sx,
          y: 0.08,
          z: sz,
          facingYaw: side < 0 ? -Math.PI / 2 : Math.PI / 2,
          seatHeight: 0.46,
          exitX: Math.round((sx - side * 0.85) * 100) / 100,
          exitZ: Math.round((sz + 0.65) * 100) / 100,
        });
      }
      continue;
    }

    if (
      b.archetype === 'clinic' ||
      b.archetype === 'pharmacy' ||
      b.archetype === 'bank_bw' ||
      b.archetype === 'metro_station' ||
      b.archetype === 'museum_library' ||
      b.archetype === 'fashion_shop'
    ) {
      const sx = Math.round((b.x + Math.min(hw - 2.1, 3.8)) * 100) / 100;
      const sz = Math.round((b.z + 1.2) * 100) / 100;
      seats.push({
        id: `seat-wait-${b.id}-${seq++}`,
        label: `BANQUETTE · ${b.name}`,
        kind: 'waiting_bench',
        x: sx,
        y: 0.08,
        z: sz,
        facingYaw: Math.PI / 2,
        seatHeight: 0.46,
        exitX: Math.round((sx - 0.95) * 100) / 100,
        exitZ: sz,
      });
    }
  }

  // 3. Assises additionnelles pour les terrains qui n'ont pas généré de prop 'bench'
  for (const rz of recreationZones) {
    if (rz.kind === 'football_stadium') {
      // Gradins nord et sud du grand stade
      for (const side of [-1, 1]) {
        const gz = Math.round((rz.z + side * (rz.d / 2 - 3.6)) * 100) / 100;
        seats.push({
          id: `seat-stadium-${rz.id}-${seq++}`,
          label: 'GRADIN DU STADE',
          kind: 'bench',
          x: rz.x,
          y: 0.55,
          z: gz,
          facingYaw: side > 0 ? 0 : Math.PI,
          seatHeight: 0.45,
          exitX: rz.x,
          exitZ: Math.round((gz - side * 1.1) * 100) / 100,
        });
      }
    }
  }

  return seats;
}

/**
 * Ajoute toutes les places assises praticables des réseaux de transport en commun :
 * bancs d'abribus (B1/B2/B3), bancs de quais tramway (T1/T2/T3) et quais métro (M1/M2/M3).
 */
export function addTransitSeats(
  seats: SeatSpot[],
  busNetwork: BusNetworkData,
  tramNetwork: TramNetworkData,
  metroNetwork: MetroNetworkData
): void {
  let seq = seats.length + 1;

  // 1. Bancs d'abribus B1, B2 & B3 (sur les avancées / bus bulbs)
  for (const stop of busNetwork.stops) {
    if (stop.isStation) continue;
    for (const bulb of stop.bulbs) {
      const fx = bulb.faceX;
      const fz = bulb.faceZ;
      const rotY = Math.atan2(fx, fz);
      const facingYaw = normAngle(rotY + Math.PI);
      const sx = Math.round((bulb.x - fx * 0.45) * 100) / 100;
      const sz = Math.round((bulb.z - fz * 0.45) * 100) / 100;
      seats.push({
        id: `seat-bus-stop-${stop.id}-${seq++}`,
        label: `BANC ARRÊT ${stop.lineId} · ${stop.shortName}`,
        kind: 'bus_stop_bench',
        x: sx,
        y: bulb.y + BUS_BULB_HEIGHT,
        z: sz,
        facingYaw,
        seatHeight: 0.46,
        exitX: Math.round((sx + fx * 0.85) * 100) / 100,
        exitZ: Math.round((sz + fz * 0.85) * 100) / 100,
      });
    }
  }

  // 2. Bancs de stations Tramway T1, T2 & T3 (2 bancs par quai)
  for (const st of tramNetwork.allStops) {
    const isX = st.axis === 'x';
    for (const pl of st.platforms) {
      const tanX = pl.tangentX ?? (isX ? 1 : 0);
      const tanZ = pl.tangentZ ?? (isX ? 0 : 1);
      const benchShift = -(st.platformWidth / 2 - 0.56);
      const rotY = Math.atan2(pl.faceX, pl.faceZ);
      const facingYaw = normAngle(rotY + Math.PI);
      for (const off of [-3.4, 3.4]) {
        const sx = Math.round((pl.x + pl.faceX * benchShift + off * tanX) * 100) / 100;
        const sz = Math.round((pl.z + pl.faceZ * benchShift + off * tanZ) * 100) / 100;
        seats.push({
          id: `seat-tram-${st.id}-${seq++}`,
          label: `BANC TRAM ${st.lineId} · ${st.shortName}`,
          kind: 'waiting_bench',
          x: sx,
          y: (pl.y ?? 0) + PLATFORM_HEIGHT,
          z: sz,
          facingYaw,
          seatHeight: 0.46,
          exitX: Math.round((sx + pl.faceX * 0.78) * 100) / 100,
          exitZ: Math.round((sz + pl.faceZ * 0.78) * 100) / 100,
        });
      }
    }
  }

  // 3. Bancs de quais Métro M1, M2 & M3 (souterrains & aériens)
  for (const st of metroNetwork.allStations) {
    for (const bn of st.benches) {
      const fx = Math.sin(bn.rotY);
      const fz = Math.cos(bn.rotY);
      seats.push({
        id: `seat-metro-${st.id}-${seq++}`,
        label: bn.label,
        kind: 'waiting_bench',
        x: bn.x,
        y: bn.y,
        z: bn.z,
        facingYaw: normAngle(bn.rotY + Math.PI),
        seatHeight: 0.46,
        exitX: Math.round((bn.x + fx * 0.85) * 100) / 100,
        exitZ: Math.round((bn.z + fz * 0.85) * 100) / 100,
      });
    }
  }
}

/** Retourne la place assise la plus proche du joueur dans le rayon donné. */
export function findNearestSeat(pos: Vec3, seats: readonly SeatSpot[], maxDist = 2.05): SeatSpot | null {
  let best: SeatSpot | null = null;
  let bestD = maxDist;
  for (const s of seats) {
    if (Math.abs(pos.y - s.y) > 1.25) continue;
    const d = Math.hypot(pos.x - s.x, pos.z - s.z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
