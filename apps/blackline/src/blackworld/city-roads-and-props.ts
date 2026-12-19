import type { BuildingArchetype, DistrictId, Prop } from '../types.ts';
import type { BuildingSpec, BuildingShape, FacadeStyle } from './buildings-data.ts';
import { vehicleFootprint, type CarVariant } from './vehicle-footprint.ts';
export { vehicleFootprint, type CarVariant } from './vehicle-footprint.ts';
import { CITY_HALF, districtAt } from './districts.ts';
import { waterLevelAt } from './terrain.ts';
import {
  HOUSE_CENTER_X,
  HOUSE_CENTER_Z,
  HOUSE_DEPTH,
  HOUSE_WIDTH,
  isInPlayerDriveway,
  PLAYER_HOUSE_ID,
  PLAYER_HOUSE_LOT,
  PLAYER_HOUSE_NAME,
} from './player-house-layout.ts';
import { isInBusStopZone } from './bus-layout.ts';
import { isInTramCorridor } from './tram-layout.ts';
import { isInWarehouseZone } from './truck-layout.ts';

import {
  BLOCK_INSET,
  CAR_COLORS,
  CITY_PLAZAS,
  type CarPlacement,
  type CityBlock,
  type CrosswalkStrip,
  DISTRICT_PALETTES,
  GRID_AXES,
  HARBOR_BOUNDS,
  INFILL_ARCHETYPES,
  type LampPlacement,
  lotBounds,
  PLAZA_ADJACENT_LANDMARKS,
  PLAZA_BLOCK_KEYS,
  PRELAID_ROUNDABOUTS,
  RECREATION_BLOCK_KEYS,
  type RecreationZone,
  type RoadRect,
  roadHalfWidth,
  SIDEWALK_W,
  type SidewalkRect,
  SLOT_LANDMARKS,
  type TrafficLightPlacement,
  type TreeKind,
  type TreePlacement,
  isHarborBlock,
  isInHarborWater,
  isRoundaboutCenter,
} from "./city-layout-types.ts";

/** Construit le réseau routier orthogonal en rectangles STRICTEMENT disjoints (carrefours + tronçons). */
export function buildOrthogonalRoads(): RoadRect[] {
  const roads: RoadRect[] = [];

  // 1. Carrefours carrés/rectangulaires aux 81 intersections de la grille 8 × 8 complète
  for (let iz = 0; iz < GRID_AXES.length; iz++) {
    for (let ix = 0; ix < GRID_AXES.length; ix++) {
      const ax = GRID_AXES[ix];
      const az = GRID_AXES[iz];
      roads.push({
        x: ax,
        z: az,
        w: roadHalfWidth(ax) * 2,
        d: roadHalfWidth(az) * 2,
        rotY: 0,
        kind: 'crossing',
      });
    }
  }

  // 2. Tronçons horizontaux entre deux axes verticaux consécutifs
  for (let iz = 0; iz < GRID_AXES.length; iz++) {
    const az = GRID_AXES[iz];
    const kind: RoadRect['kind'] = az === 0 ? 'main' : 'secondary';
    const d = roadHalfWidth(az) * 2;
    for (let ix = 0; ix < GRID_AXES.length - 1; ix++) {
      const axL = GRID_AXES[ix];
      const axR = GRID_AXES[ix + 1];
      const x1 = axL + roadHalfWidth(axL);
      const x2 = axR - roadHalfWidth(axR);
      roads.push({
        x: (x1 + x2) / 2,
        z: az,
        w: x2 - x1,
        d,
        rotY: 0,
        kind,
      });
    }
  }

  // 3. Tronçons verticaux entre deux axes horizontaux consécutifs
  for (let ix = 0; ix < GRID_AXES.length; ix++) {
    const ax = GRID_AXES[ix];
    const kind: RoadRect['kind'] = ax === 0 ? 'main' : 'secondary';
    const w = roadHalfWidth(ax) * 2;
    for (let iz = 0; iz < GRID_AXES.length - 1; iz++) {
      const azT = GRID_AXES[iz];
      const azB = GRID_AXES[iz + 1];
      const z1 = azT + roadHalfWidth(azT);
      const z2 = azB - roadHalfWidth(azB);
      roads.push({
        x: ax,
        z: (z1 + z2) / 2,
        w,
        d: z2 - z1,
        rotY: 0,
        kind,
      });
    }
  }

  return roads;
}

/** Construit les trottoirs périmétriques de chaque îlot (4 bandes disjointes par îlot, ne traversent jamais les rues). */
export function buildBlockSidewalks(blocks: readonly CityBlock[]): SidewalkRect[] {
  const sidewalks: SidewalkRect[] = [];
  for (const b of blocks) {
    const fullW = b.curbRight - b.curbLeft;
    const innerD = b.curbBottom - b.curbTop - SIDEWALK_W * 2;
    const cx = (b.curbLeft + b.curbRight) / 2;
    const cz = (b.curbTop + b.curbBottom) / 2;
    // Nord & Sud
    sidewalks.push(
      { x: cx, z: b.curbTop + SIDEWALK_W / 2, w: fullW, d: SIDEWALK_W, district: b.district },
      { x: cx, z: b.curbBottom - SIDEWALK_W / 2, w: fullW, d: SIDEWALK_W, district: b.district }
    );
    // Ouest & Est (bornés strictement entre les bandes Nord et Sud)
    sidewalks.push(
      { x: b.curbLeft + SIDEWALK_W / 2, z: cz, w: SIDEWALK_W, d: innerD, district: b.district },
      { x: b.curbRight - SIDEWALK_W / 2, z: cz, w: SIDEWALK_W, d: innerD, district: b.district }
    );
  }
  return sidewalks;
}

/** Passages piétons alignés aux 4 branches de chaque carrefour de la grille 8 × 8. */
export function buildCrosswalks(): CrosswalkStrip[] {
  const out: CrosswalkStrip[] = [];
  for (const ix of GRID_AXES) {
    for (const iz of GRID_AXES) {
      const hx = roadHalfWidth(ix);
      const hz = roadHalfWidth(iz);
      const pad = isRoundaboutCenter(ix, iz) ? 3.2 : 2.0;
      if (ix > -CITY_HALF + 30) {
        out.push({ x: ix - hx - pad, z: iz, horizontal: false, spanHalf: hz - 1.2 });
      }
      if (ix < CITY_HALF - 30) {
        out.push({ x: ix + hx + pad, z: iz, horizontal: false, spanHalf: hz - 1.2 });
      }
      if (iz > -CITY_HALF + 30) {
        out.push({ x: ix, z: iz - hz - pad, horizontal: true, spanHalf: hx - 1.2 });
      }
      if (iz < CITY_HALF - 30) {
        out.push({ x: ix, z: iz + hz + pad, horizontal: true, spanHalf: hx - 1.2 });
      }
    }
  }
  return out;
}

/** Véhicules variés garés en créneau le long des bordures (strictement hors emprise tramway). */
export function buildPrelaidCars(): CarPlacement[] {
  const cars: CarPlacement[] = [];
  const addCar = (x: number, z: number, rotY: number, seed: number, forceVariant?: CarVariant) => {
    if (isInHarborWater(x, z, 2.5)) return;
    // Sur le Grand Boulevard Z=0 (double voie tramway + voies extérieures mobiles) et sur tout corridor tramway, aucun stationnement gênant
    if (Math.abs(z) < 7.2 && Math.abs(x) < 375) return;
    if (isInTramCorridor(x, z, 1.55)) return;
    if (isInBusStopZone(x, z, 1.8)) return;
    if (isInWarehouseZone(x, z, 1.8)) return;
    const district = districtAt(x, z);
    const vIdx = seed % 20;
    const variant: CarVariant =
      forceVariant ??
      (district === 'owl' && vIdx === 0
        ? 'patrol'
        : vIdx === 1 || vIdx === 11
          ? 'motorcycle'
          : vIdx === 2
            ? 'bus'
            : vIdx === 3 || (district === 'port_aigue' && vIdx % 4 === 0) || (district === 'apex_chantier' && vIdx % 5 === 0)
              ? 'truck'
              : vIdx === 4
                ? 'ambulance'
                : vIdx === 5
                  ? 'utility'
                  : vIdx < 11
                    ? 'sedan'
                    : vIdx < 17
                      ? 'suv'
                      : 'van');
    const color =
      variant === 'patrol'
        ? 0x263847
        : variant === 'ambulance'
          ? 0xf0f4f5
          : variant === 'bus'
            ? 0x275f78
            : variant === 'utility'
              ? 0xd68c2e
              : variant === 'truck'
                ? CAR_COLORS[(seed + 2) % CAR_COLORS.length]
                : CAR_COLORS[seed % CAR_COLORS.length];
    cars.push({ x, z, rotY, color, variant, district });
  };

  let idx = 0;
  // Boulevards centraux X=0 & Z=0 (chaussée 20 m) : places de parking en créneau le long des bordures (±8.65 m)
  const blvdParkOff = roadHalfWidth(0) - 1.35;
  for (let i = 0; i < GRID_AXES.length - 1; i++) {
    const mid = (GRID_AXES[i] + GRID_AXES[i + 1]) / 2;
    for (const off of [-26, 26]) {
      addCar(mid + off, blvdParkOff, Math.PI / 2, idx++);
      addCar(mid - off, -blvdParkOff, -Math.PI / 2, idx++);
      addCar(blvdParkOff, mid + off, 0, idx++);
      addCar(-blvdParkOff, mid - off, Math.PI, idx++);
    }
    // Motos garées près des extrémités droites des tronçons centraux (hors carrefour)
    addCar(mid + 12, blvdParkOff + 0.35, Math.PI / 2 + 0.2, idx++, 'motorcycle');
    addCar(-(blvdParkOff + 0.35), mid - 12, Math.PI - 0.2, idx++, 'motorcycle');
  }
  // Avenues et axes tramway : berlines, SUV, utilitaires et motos dans les cases de parking dédiées
  for (const ax of [-360, -240, -120, 120, 240, 360]) {
    const parkOff = roadHalfWidth(ax) - 1.3;
    for (let i = 1; i < GRID_AXES.length - 1; i++) {
      const mid = (GRID_AXES[i] + GRID_AXES[i + 1]) / 2;
      const secVariant: CarVariant = i % 5 === 0 ? 'motorcycle' : i % 4 === 0 ? 'utility' : i % 3 === 0 ? 'van' : i % 2 === 0 ? 'suv' : 'sedan';
      if (i % 2 === 0) {
        addCar(ax + parkOff, mid, 0, idx++, secVariant);
      }
      if (i % 2 === 1) {
        addCar(mid, ax + parkOff, Math.PI / 2, idx++, secVariant);
      }
    }
  }
  return cars;
}

/** Lampadaires implantés strictement sur les bordures extérieures de trottoir des îlots. */
export function buildPrelaidLamps(blocks: readonly CityBlock[]): LampPlacement[] {
  const lamps: LampPlacement[] = [];
  for (const b of blocks) {
    const leftEdge = b.curbLeft + 0.45;
    const rightEdge = b.curbRight - 0.45;
    const topEdge = b.curbTop + 0.45;
    const botEdge = b.curbBottom - 0.45;
    for (const t of [0.28, 0.72]) {
      const lx = Math.round((b.curbLeft + (b.curbRight - b.curbLeft) * t) * 10) / 10;
      const lz = Math.round((b.curbTop + (b.curbBottom - b.curbTop) * t) * 10) / 10;
      if (!isInTramCorridor(lx, topEdge, 0.6) && !isInBusStopZone(lx, topEdge, 0.8) && !isInWarehouseZone(lx, topEdge, 0.8)) lamps.push({ x: lx, z: topEdge, rotY: 0, district: districtAt(lx, topEdge) });
      if (!isInTramCorridor(lx, botEdge, 0.6) && !isInBusStopZone(lx, botEdge, 0.8) && !isInWarehouseZone(lx, botEdge, 0.8)) lamps.push({ x: lx, z: botEdge, rotY: Math.PI, district: districtAt(lx, botEdge) });
      if ((b.ix + b.iz) % 2 === 0) {
        if (!isInTramCorridor(leftEdge, lz, 0.6) && !isInBusStopZone(leftEdge, lz, 0.8) && !isInWarehouseZone(leftEdge, lz, 0.8)) lamps.push({ x: leftEdge, z: lz, rotY: -Math.PI / 2, district: districtAt(leftEdge, lz) });
        if (!isInTramCorridor(rightEdge, lz, 0.6) && !isInBusStopZone(rightEdge, lz, 0.8) && !isInWarehouseZone(rightEdge, lz, 0.8)) lamps.push({ x: rightEdge, z: lz, rotY: Math.PI / 2, district: districtAt(rightEdge, lz) });
      }
    }
  }
  return lamps;
}

/** Feux tricolores positionnés en bordure de chaussée (laisse le centre du trottoir 100 % libre aux PNJ). */
export function buildPrelaidTrafficLights(): TrafficLightPlacement[] {
  const lights: TrafficLightPlacement[] = [];
  const signalAxes = [-360, -240, -120, 0, 120, 240, 360];
  for (const ix of signalAxes) {
    for (const iz of signalAxes) {
      if (isRoundaboutCenter(ix, iz)) continue;
      const ox = roadHalfWidth(ix) + 0.52;
      const oz = roadHalfWidth(iz) + 0.52;
      if (!isInTramCorridor(ix + ox, iz + oz, 0.35)) lights.push({ x: ix + ox, z: iz + oz, rotY: Math.PI });
      if (!isInTramCorridor(ix - ox, iz - oz, 0.35)) lights.push({ x: ix - ox, z: iz - oz, rotY: 0 });
    }
  }
  return lights;
}

/** Arbres feuillus, conifères et buissons alignés dans les cours, parcs et bordures (zéro bitume / bâtiment / stade). */
export function buildPrelaidTrees(
  blocks: readonly CityBlock[],
  buildings: readonly BuildingSpec[],
  recreationZones: readonly RecreationZone[] = []
): TreePlacement[] {
  const trees: TreePlacement[] = [];
  const tooCloseToOccupied = (x: number, z: number): boolean => {
    if (
      x >= PLAYER_HOUSE_LOT.minX - 1.5 &&
      x <= PLAYER_HOUSE_LOT.maxX + 1.5 &&
      z >= PLAYER_HOUSE_LOT.minZ - 1.5 &&
      z <= PLAYER_HOUSE_LOT.maxZ + 1.5
    ) {
      return true;
    }
    if (isInPlayerDriveway(x, z, 2.5)) return true;
    if (isInTramCorridor(x, z, 2.1)) return true;
    if (isInBusStopZone(x, z, 1.5)) return true;
    if (isInWarehouseZone(x, z, 1.5)) return true;
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w / 2 + 2.8 && Math.abs(z - b.z) < b.d / 2 + 2.8) return true;
    }
    for (const pl of CITY_PLAZAS) {
      if (Math.abs(x - pl.x) < pl.w / 2 + 1.2 && Math.abs(z - pl.z) < pl.d / 2 + 1.2) return true;
    }
    for (const rz of recreationZones) {
      if (rz.kind === 'courtyard_park') continue;
      if (Math.abs(x - rz.x) < rz.w / 2 + 2.2 && Math.abs(z - rz.z) < rz.d / 2 + 2.2) return true;
    }
    return false;
  };

  let idx = 0;
  for (const b of blocks) {
    // Retrait net (>= 3,4 m) des angles intérieurs afin que les couronnes de sapins et buissons
    // n'empiètent jamais sur le couloir piéton des trottoirs ni sur les virages PNJ.
    const candidates: [number, number, TreeKind?][] = [
      [b.inL + 2.2, b.midZ],
      [b.inR - 2.2, b.midZ],
      [b.midX, b.inT + 2.2],
      [b.midX, b.inB - 2.2],
      [b.inL + 3.6, b.inT + 3.6, 'pine'],
      [b.inR - 3.6, b.inB - 3.6, 'pine'],
      [b.inL + 3.4, b.inB - 3.4, 'bush'],
      [b.inR - 3.4, b.inT + 3.4, 'bush'],
      [b.midX - 9.5, b.midZ - 9.5, 'bush'],
      [b.midX + 9.5, b.midZ + 9.5, 'bush'],
    ];
    if (b.district === 'sylva' || b.district === 'givremur' || RECREATION_BLOCK_KEYS.has(`${b.ix},${b.iz}`)) {
      candidates.push(
        [b.inL + 2.8, b.midZ - 18, 'pine'],
        [b.inR - 2.8, b.midZ + 18, 'pine'],
        [b.midX - 18, b.inT + 2.8, 'bush'],
        [b.midX + 18, b.inB - 2.8, 'bush']
      );
    }
    for (const [tx, tz, forcedKind] of candidates) {
      if (tooCloseToOccupied(tx, tz)) continue;
      if (trees.some((t) => Math.hypot(t.x - tx, t.z - tz) < (forcedKind === 'bush' ? 3.2 : 5.4))) continue;
      const hash = (idx * 2654435761) >>> 0;
      idx++;
      const dist = districtAt(tx, tz);
      const kind: TreeKind =
        forcedKind ??
        (dist === 'givremur'
          ? hash % 3 === 0
            ? 'deciduous'
            : 'pine'
          : hash % 5 === 0
            ? 'pine'
            : hash % 5 === 1
              ? 'bush'
              : 'deciduous');
      trees.push({
        x: Math.round(tx * 10) / 10,
        z: Math.round(tz * 10) / 10,
        scale: kind === 'bush' ? 0.85 + (hash % 35) * 0.01 : 0.88 + (hash % 38) * 0.01,
        rotY: (hash % 628) / 100,
        district: dist,
        kind,
      });
    }
  }
  return trees;
}

/** Mobilier urbain dense : fontaines, bancs, abribus, terrasses, bornes incendie, panneaux, chantiers et couverts réalistes. */
export function buildPrelaidUrbanProps(blocks: readonly CityBlock[], buildings: readonly BuildingSpec[] = []): Prop[] {
  const props: Prop[] = [];

  const isDoorClear = (x: number, z: number, pad = 1.4) => {
    if (isInHarborWater(x, z, pad + 1)) return false;
    if (isInTramCorridor(x, z, pad + 0.5)) return false;
    if (isInBusStopZone(x, z, pad + 0.8)) return false;
    if (isInWarehouseZone(x, z, pad + 0.8)) return false;
    if (isInPlayerDriveway(x, z, pad + 1.0)) return false;
    if (
      x >= PLAYER_HOUSE_LOT.minX - pad &&
      x <= PLAYER_HOUSE_LOT.maxX + pad &&
      z >= PLAYER_HOUSE_LOT.minZ - pad &&
      z <= PLAYER_HOUSE_LOT.maxZ + pad
    ) {
      return false;
    }
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) return false;
      if (b.enterable && Math.hypot(x - b.x, z - (b.z + b.d / 2 + 1.4)) < 2.9 + pad * 0.5) return false;
    }
    return true;
  };

  // 1. Fontaines, bancs & poubelles sur les 6 places
  for (const pl of CITY_PLAZAS) {
    if (pl.hasFountain) {
      props.push({
        kind: 'fountain',
        x: pl.x,
        z: pl.z,
        w: 5.4,
        d: 5.4,
        h: 3.1,
        color: 0x8ea3a6,
        collisionOnly: true,
        district: pl.district,
      });
    }
    for (const [bx, bz, rotY] of [
      [pl.x - 10, pl.z - 6, 0],
      [pl.x + 10, pl.z - 6, 0],
      [pl.x - 10, pl.z + 6, Math.PI],
      [pl.x + 10, pl.z + 6, Math.PI],
    ] as const) {
      props.push({
        kind: 'bench',
        x: bx,
        z: bz,
        w: 2.2,
        d: 0.75,
        h: 0.85,
        rotY,
        color: 0x7d5d40,
        district: pl.district,
      });
    }
    props.push({
      kind: 'bin',
      x: pl.x - 12.2,
      z: pl.z - 6,
      w: 0.6,
      d: 0.6,
      h: 0.9,
      district: pl.district,
    });
  }

  // 2. Abribus, bancs de trottoir, jardinières et mobilier ciblé sur chaque îlot
  let propIdx = 0;
  for (const b of blocks) {
    const key = `${b.ix},${b.iz}`;
    const d = b.district;

    // Abribus sur les bordures d'îlots le long des grands boulevards (X=0 ou Z=0)
    if (!PLAZA_BLOCK_KEYS.has(key) && (b.ix === 3 || b.ix === 4 || b.iz === 3 || b.iz === 4) && (b.ix + b.iz) % 2 === 0) {
      props.push({
        kind: 'bus_stop',
        x: Math.round(b.midX * 10) / 10,
        z: Math.round((b.inT + 0.9) * 10) / 10,
        w: 3.6,
        d: 1.4,
        h: 2.6,
        district: d,
      });
    }

    // Banc + poubelle sur bordure intérieure de trottoir (hors places et stades)
    if (!PLAZA_BLOCK_KEYS.has(key)) {
      props.push(
        {
          kind: 'bench',
          x: Math.round((b.midX - 5.5) * 10) / 10,
          z: Math.round((b.inB - 1.1) * 10) / 10,
          w: 2.2,
          d: 0.75,
          h: 0.85,
          rotY: Math.PI,
          color: 0x7d5d40,
          district: d,
        },
        {
          kind: 'bin',
          x: Math.round((b.midX - 3.6) * 10) / 10,
          z: Math.round((b.inB - 1.1) * 10) / 10,
          w: 0.6,
          d: 0.6,
          h: 0.9,
          district: d,
        },
        {
          kind: 'planter',
          x: Math.round((b.midX + 5.5) * 10) / 10,
          z: Math.round((b.inB - 1.1) * 10) / 10,
          w: 2.2,
          d: 1.1,
          h: 0.95,
          district: d,
        }
      );

      // Borne incendie sur bordure de trottoir (loin du couloir piéton central) & panneau routier
      const hx = Math.round((b.curbLeft + 0.45) * 10) / 10;
      const hz = Math.round((b.curbTop + 3.2) * 10) / 10;
      if (isDoorClear(hx, hz, 0.5)) {
        props.push({
          kind: 'hydrant',
          x: hx,
          z: hz,
          w: 0.48,
          d: 0.48,
          h: 0.88,
          color: 0xc9352b,
          district: d,
        });
      }
      if ((b.ix + b.iz) % 2 === 0) {
        const sx = Math.round((b.curbRight - 0.45) * 10) / 10;
        const sz = Math.round((b.curbTop + 3.2) * 10) / 10;
        if (isDoorClear(sx, sz, 0.5)) {
          props.push({
            kind: 'sign',
            x: sx,
            z: sz,
            w: 0.44,
            d: 0.44,
            h: 2.65,
            rotY: Math.PI,
            color: (b.ix + b.iz) % 4 === 0 ? 0xc83a32 : 0x2c6ca8,
            district: d,
          });
        }
      }
      // Équipements urbains & mini-chantiers selon les quartiers
      if (d === 'apex_chantier' || d === 'port_aigue') {
        const cx = Math.round((b.midX - 11.5) * 10) / 10;
        const cz = Math.round((b.inT + 1.4) * 10) / 10;
        if (isDoorClear(cx, cz, 1.2)) {
          props.push({
            kind: 'construction',
            x: cx,
            z: cz,
            w: 2.6,
            d: 1.5,
            h: 1.45,
            color: d === 'apex_chantier' ? 0xd98e29 : 0x3b6578,
            district: d,
          });
        }
      }
    }

    if (PLAZA_BLOCK_KEYS.has(key) || RECREATION_BLOCK_KEYS.has(key)) continue;
    // Mobilier tactique/commercial placé proprement en bordure de jardin d'îlot (pas au milieu d'un vide gris)
    if ((b.ix + b.iz) % 3 !== 0) continue;
    const pool: Prop['kind'][] =
      d === 'port_aigue'
        ? ['container', 'truck', 'crate', 'construction']
        : d === 'apex_chantier' || d === 'braise'
          ? ['container', 'barrier', 'crate', 'construction']
          : ['kiosk', 'planter', 'bench'];
    const kind = pool[propIdx++ % pool.length];
    const w = kind === 'container' ? 7.4 : kind === 'truck' ? 6.8 : kind === 'kiosk' ? 3.2 : kind === 'barrier' ? 3.8 : kind === 'construction' ? 3.2 : 2.1;
    const dp = kind === 'container' ? 2.8 : kind === 'truck' ? 2.6 : kind === 'kiosk' ? 2.4 : kind === 'barrier' ? 1.0 : kind === 'construction' ? 1.8 : 1.5;
    const h = kind === 'container' ? 3.0 : kind === 'truck' ? 3.0 : kind === 'kiosk' ? 2.7 : kind === 'barrier' ? 1.15 : kind === 'construction' ? 1.65 : 1.35;
    const px = Math.round((b.midX + 12.5) * 10) / 10;
    const pz = Math.round(b.midZ * 10) / 10;
    if (isDoorClear(px, pz, Math.max(w, dp) * 0.5)) {
      props.push({
        kind,
        x: px,
        z: pz,
        w,
        d: dp,
        h,
        topWalkable: kind === 'truck' || kind === 'container' || kind === 'crate' || kind === 'barrier' || kind === 'bench',
        color:
          kind === 'kiosk'
            ? 0x3b6e66
            : d === 'port_aigue'
              ? 0x3b6678
              : d === 'braise'
                ? 0x6e4336
                : d === 'givremur'
                  ? 0x8ea9b8
                  : 0x5a645d,
        district: d,
      });
    }
  }

  // 3. Terrasses conviviales de café & restaurant (décalées latéralement pour préserver le couloir d'entrée libre)
  for (const b of buildings) {
    if (!b.enterable || (b.archetype !== 'bakery_cafe' && b.archetype !== 'restaurant')) continue;
    const sideX = b.w >= 12 ? 4.3 : 3.7;
    for (const side of [-1, 1]) {
      const tx = Math.round((b.x + side * sideX) * 10) / 10;
      const tz = Math.round((b.z + b.d / 2 + 1.85) * 10) / 10;
      if (!isDoorClear(tx, tz, 0.9)) continue;
      props.push({
        kind: 'terrace',
        x: tx,
        z: tz,
        w: 1.75,
        d: 1.75,
        h: 2.35,
        color: b.awningColor ?? 0xc45e3e,
        district: b.district,
      });
    }
  }

  // 4. +16 bancs supplémentaires de promenade (abords des 5 ronds-points & grands boulevards) + potelets
  for (const rb of PRELAID_ROUNDABOUTS) {
    const hx = roadHalfWidth(rb.x);
    const hz = roadHalfWidth(rb.z);
    const benchSpots: readonly [number, number, number][] = [
      [rb.x - hx - 1.35, rb.z - hz - 5.2, Math.PI / 2],
      [rb.x + hx + 1.35, rb.z + hz + 5.2, -Math.PI / 2],
      [rb.x - hx - 5.2, rb.z + hz + 1.35, Math.PI],
      [rb.x + hx + 5.2, rb.z - hz - 1.35, 0],
    ];
    for (const [bx, bz, rotY] of benchSpots) {
      if (!isDoorClear(bx, bz, 0.9)) continue;
      // Bancs pivotés à ±90° : on active `obb: true` pour que la boîte physique
      // épouse exactement le banc 3D et empêche tout PNJ de rester bloqué dedans.
      const rotated = Math.abs(Math.sin(rotY)) > 0.5;
      props.push({
        kind: 'bench',
        x: Math.round(bx * 10) / 10,
        z: Math.round(bz * 10) / 10,
        w: 2.2,
        d: 0.75,
        h: 0.85,
        rotY,
        ...(rotated ? { obb: true } : {}),
        color: 0x7d5d40,
        district: rb.district,
      });
    }
    // Potelets de protection aux 4 angles de trottoir des ronds-points
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = Math.round((rb.x + sx * (hx + 0.85)) * 10) / 10;
        const pz = Math.round((rb.z + sz * (hz + 0.85)) * 10) / 10;
        if (!isDoorClear(px, pz, 0.4)) continue;
        props.push({
          kind: 'bollard',
          x: px,
          z: pz,
          w: 0.32,
          d: 0.32,
          h: 0.95,
          district: rb.district,
        });
      }
    }
  }

  // 5. Nouveaux éléments de mobilier urbain le long des trottoirs : colonnes Morris, stations vélos,
  //    bornes électriques, boîtes aux lettres et bancs de promenade supplémentaires
  for (const b of blocks) {
    const key = `${b.ix},${b.iz}`;
    if (PLAZA_BLOCK_KEYS.has(key)) continue;
    const d = b.district;
    const h = (b.ix * 13 + b.iz * 29) >>> 0;

    // Colonne Morris / kiosque d'affichage culturel en retrait intérieur du trottoir (couloir piéton dégagé)
    if (h % 3 === 0) {
      const mx = Math.round((b.inL + 0.75) * 10) / 10;
      const mz = Math.round((b.curbBottom - 4.4) * 10) / 10;
      if (isDoorClear(mx, mz, 0.85)) {
        props.push({
          kind: 'billboard_column',
          x: mx,
          z: mz,
          w: 1.15,
          d: 1.15,
          h: 3.4,
          color: d === 'owl' ? 0x2f4d43 : d === 'braise' ? 0x5c362c : 0x324759,
          district: d,
        });
      }
    }

    // Station de vélos en libre-service
    if (h % 4 === 1) {
      const vx = Math.round((b.midX + 12.2) * 10) / 10;
      const vz = Math.round((b.inT + 1.05) * 10) / 10;
      if (isDoorClear(vx, vz, 1.0)) {
        props.push({
          kind: 'bike_rack',
          x: vx,
          z: vz,
          w: 3.2,
          d: 1.1,
          h: 1.15,
          color: 0x3b8896,
          district: d,
        });
      }
    }

    // Borne de recharge véhicule électrique en bordure de chaussée
    if (h % 4 === 2) {
      const ex = Math.round((b.midX - 13.5) * 10) / 10;
      const ez = Math.round((b.curbTop + 0.42) * 10) / 10;
      if (isDoorClear(ex, ez, 0.6)) {
        props.push({
          kind: 'ev_charger',
          x: ex,
          z: ez,
          w: 0.56,
          d: 0.44,
          h: 1.68,
          color: 0x38d9a9,
          district: d,
        });
      }
    }

    // Boîte aux lettres postale en bordure de trottoir (loin des angles de virage PNJ)
    if (h % 3 === 2) {
      const px = Math.round((b.curbRight - 0.44) * 10) / 10;
      const pz = Math.round((b.curbBottom - 4.2) * 10) / 10;
      if (isDoorClear(px, pz, 0.5)) {
        props.push({
          kind: 'mailbox',
          x: px,
          z: pz,
          w: 0.5,
          d: 0.46,
          h: 1.32,
          color: 0xe6b835,
          district: d,
        });
      }
    }
  }

  return props;
}

/**
 * Colliders physiques exacts des stades, terrains, aires de jeux, skateparks et parcs de fitness.
 * Pur TypeScript sans Three.js pour respecter le découpage du bundle.
 */
export function buildRecreationColliders(zones: readonly RecreationZone[] = []): Prop[] {
  const cols: Prop[] = [];
  if (!zones) return cols;
  for (const z of zones) {
    const push = (
      kind: Prop['kind'],
      x: number,
      zCoord: number,
      w: number,
      d: number,
      h: number,
      y = 0,
      extra?: Partial<Prop>
    ) => {
      cols.push({
        kind,
        x,
        z: zCoord,
        w,
        d,
        h,
        ...(y > 0 ? { y } : {}),
        collisionOnly: true,
        district: z.district,
        ...extra,
      });
    };

    switch (z.kind) {
      case 'football_stadium': {
        const pitchW = z.w - 14;
        const pitchD = z.d - 16;
        for (const side of [-1, 1]) {
          const endX = z.x + side * (pitchW / 2 - 0.6);
          const goalW = 7.3;
          push('sports_prop', endX, z.z - goalW / 2, 0.35, 0.35, 2.5);
          push('sports_prop', endX, z.z + goalW / 2, 0.35, 0.35, 2.5);
          push('sports_prop', endX + side * 2.1, z.z, 0.35, goalW, 2.45, 0, { passBullets: true });

          const standZ = z.z + side * (pitchD / 2 + 4.4);
          const standW = pitchW * 0.72;
          push('wall', z.x, standZ, standW, 4.8, 3.2, 0, { topWalkable: true });
        }
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            push('lamp', z.x + sx * (pitchW / 2 + 2.8), z.z + sz * (pitchD / 2 + 2.5), 0.6, 0.6, 13.5);
          }
        }
        break;
      }

      case 'basketball_court': {
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.5);
          push('sports_prop', endX + side * 0.65, z.z, 0.55, 0.55, 3.6);
        }
        push('bench', z.x - 4, z.z + z.d / 2 + 1.1, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 4, z.z + z.d / 2 + 1.1, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'handball_court': {
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.3);
          push('sports_prop', endX, z.z - 1.6, 0.3, 0.3, 2.1);
          push('sports_prop', endX, z.z + 1.6, 0.3, 0.3, 2.1);
          push('sports_prop', endX + side * 0.58, z.z, 1.1, 3.2, 2.05, 0, { passBullets: true });
        }
        push('sign', z.x, z.z - z.d / 2 - 0.9, 2.4, 0.45, 3.5);
        push('bench', z.x - 4.2, z.z + z.d / 2 + 1.0, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 4.2, z.z + z.d / 2 + 1.0, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'tennis_court': {
        const cd = z.d - 3.2;
        push('sports_prop', z.x, z.z, 0.25, cd + 1.1, 1.05, 0, { passBullets: true });
        push('sports_prop', z.x, z.z - cd / 2 - 1.35, 0.85, 0.85, 1.9);
        break;
      }

      case 'volleyball_court': {
        const cd = z.d - 3.2;
        push('sports_prop', z.x, z.z - cd / 2 - 0.35, 0.28, 0.28, 2.5);
        push('sports_prop', z.x, z.z + cd / 2 + 0.35, 0.28, 0.28, 2.5);
        push('sports_prop', z.x, z.z, 0.22, cd + 0.6, 2.35, 0, { passBullets: true });
        push('bench', z.x - 3.4, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 3.4, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'multisport_court': {
        for (const side of [-1, 1]) {
          const endX = z.x + side * (z.w / 2 - 1.1);
          push('sports_prop', endX, z.z - 1.45, 0.3, 0.3, 3.1);
          push('sports_prop', endX, z.z + 1.45, 0.3, 0.3, 3.1);
          push('sports_prop', endX + side * 0.45, z.z, 0.9, 2.9, 2.1, 0, { passBullets: true });
        }
        push('bench', z.x - 3.6, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 3.6, z.z + z.d / 2 + 0.9, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'playground': {
        const swX = z.x - z.w * 0.26;
        const swZ = z.z - z.d * 0.12;
        push('playground', swX - 1.9, swZ, 0.45, 1.3, 2.8);
        push('playground', swX + 1.9, swZ, 0.45, 1.3, 2.8);
        const slX = z.x + z.w * 0.22;
        const slZ = z.z - z.d * 0.1;
        push('playground', slX, slZ, 1.65, 1.65, 3.1, 0, { topWalkable: true });
        push('playground', slX, slZ + 1.8, 0.85, 2.4, 1.25);
        push('playground', z.x, z.z + z.d * 0.22, 2.5, 2.5, 1.15);
        push('playground', z.x - z.w * 0.26, z.z + z.d * 0.24, 3.4, 2.8, 0.34, 0, { topWalkable: true });
        push('bench', z.x - 2.6, z.z + z.d / 2 - 0.7, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + 2.6, z.z + z.d / 2 - 0.7, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'skatepark': {
        for (const side of [-1, 1]) {
          const rx = z.x + side * (z.w * 0.34);
          push('sports_prop', rx + side * 0.9, z.z, 2.4, z.d * 0.65, 1.55, 0, { topWalkable: true });
        }
        push('sports_prop', z.x, z.z, 4.2, 3.6, 0.72, 0, { topWalkable: true });
        push('sports_prop', z.x, z.z + 2.6, 4.8, 0.26, 0.95);
        push('bench', z.x, z.z + z.d / 2 - 0.8, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'fitness_park': {
        for (const ox of [-3.4, 3.4]) {
          push('sports_prop', z.x + ox, z.z - 2.0, 2.74, 1.52, 0.86, 0, { topWalkable: true });
        }
        for (const px of [-2.4, 0, 2.4]) {
          push('sports_prop', z.x + px, z.z + 2.4, 0.35, 0.35, 2.4);
        }
        push('sports_prop', z.x + 4.4, z.z + 2.4, 2.8, 0.9, 1.25);
        push('bench', z.x - 4.8, z.z + 2.5, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        break;
      }

      case 'courtyard_park': {
        for (const [fx, fz] of [
          [z.x - z.w * 0.28, z.z - z.d * 0.28],
          [z.x + z.w * 0.28, z.z + z.d * 0.28],
        ] as const) {
          push('planter', fx, fz, 2.4, 2.4, 0.95, 0, { topWalkable: true });
        }
        push('bench', z.x - z.w * 0.25, z.z + z.d * 0.24, 2.1, 0.75, 0.85, 0, { topWalkable: true });
        push('bench', z.x + z.w * 0.25, z.z - z.d * 0.24, 2.1, 0.75, 0.85, 0, { rotY: Math.PI, topWalkable: true });
        break;
      }
    }
  }
  return cols;
}
