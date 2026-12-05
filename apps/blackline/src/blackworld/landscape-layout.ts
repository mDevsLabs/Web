/**
 * ============================================================================
 * PLAN PAYSAGER & DÉCORATION URBAINE DE BLACKOWL (PUR TS, ZÉRO OVERLAP)
 * ============================================================================
 *
 * Dispose de manière déterministe et harmonieuse toute la décoration extérieure :
 *  - Végétation & contenants : pots, bacs, jardinières (terre cuite, béton,
 *    métal, céramique, plastique recyclé) ; plantes grimpantes & murs végétaux
 *    (lierre, clématite, panneaux & suspensions végétales sur façades/clôtures) ;
 *    bordures, gravier & pas japonais structurant les allées végétales ;
 *  - Éclairage & ambiance : guirlandes lumineuses en caténaire, lanternes,
 *    photophores, bornes de cheminement et projecteurs extérieurs ;
 *  - Points d'eau & accessoires : fontaines & bassins (pierre naturelle, métal,
 *    résine), sculptures & silhouettes (métal, acier corten, bois, céramique),
 *    carillons éoliens, mangeoires & nichoirs, panneaux décoratifs, claustras
 *    et tapis d'extérieur.
 *
 * Garanties strictes vérifiées par tests unitaires :
 *  - Zéro empiètement sur chaussée ou bassin portuaire ;
 *  - Couloir dégagé (> 2.3 m) devant chaque porte de bâtiment visitable ;
 *  - Zéro chevauchement avec les terrains de sport.
 */

import type { DistrictId, Prop } from '../types.ts';
import type { BuildingSpec } from './buildings-data.ts';
import {
  isInHarborWater,
  type CityBlock,
  type PlazaSpec,
  type RecreationZone,
  type RoadRect,
  type TreePlacement,
} from './city-layout.ts';
import { districtAt } from './districts.ts';
import { isInPlayerDriveway, PLAYER_HOUSE_LOT } from './player-house-layout.ts';
import type { DynamicPropKind } from './wind-physics.ts';

export type PlanterMaterial = 'terracotta' | 'concrete' | 'metal' | 'ceramic' | 'recycled_plastic';
export type PlanterStyle = 'pot_round' | 'pot_tall' | 'trough' | 'urn';
export type PlantSpecies = 'olive' | 'shrub' | 'flowers' | 'grass' | 'fern' | 'lavender';

export interface PlanterPlacement {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  style: PlanterStyle;
  material: PlanterMaterial;
  plant: PlantSpecies;
  district: DistrictId;
}

export type ClimbingKind = 'ivy' | 'clematis' | 'green_wall' | 'hanging_planter';

export interface ClimbingPlantPlacement {
  kind: ClimbingKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  rotY: number;
  district: DistrictId;
}

export type WalkwayKind = 'stepping_stones' | 'gravel_path' | 'stone_border';

export interface WalkwayPlacement {
  kind: WalkwayKind;
  x: number;
  z: number;
  length: number;
  width: number;
  rotY: number;
  stoneCount: number;
  district: DistrictId;
}

export type AmbientLightKind =
  | 'string_lights'
  | 'lantern_post'
  | 'lantern_ground'
  | 'photophore'
  | 'bollard'
  | 'spotlight';

export interface AmbientLightPlacement {
  kind: AmbientLightKind;
  x: number;
  y: number;
  z: number;
  x2?: number;
  z2?: number;
  rotY: number;
  district: DistrictId;
}

export type WaterFeatureMaterial = 'natural_stone' | 'metal' | 'resin';
export type WaterFeatureKind = 'fountain_tiered' | 'mirror_basin' | 'cascade_basin';

export interface WaterFeaturePlacement {
  id: string;
  kind: WaterFeatureKind;
  material: WaterFeatureMaterial;
  x: number;
  z: number;
  radius: number;
  district: DistrictId;
}

export type GardenAccessoryKind =
  | 'sculpture_corten'
  | 'sculpture_metal'
  | 'sculpture_wood'
  | 'sculpture_ceramic'
  | 'wind_chime'
  | 'bird_feeder'
  | 'birdhouse'
  | 'claustra'
  | 'deco_panel'
  | 'outdoor_rug';

export interface GardenAccessoryPlacement {
  kind: GardenAccessoryKind;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  district: DistrictId;
  accent?: number;
}

export interface MovableMicroPropSpec {
  id: number;
  kind: DynamicPropKind;
  x: number;
  y: number;
  z: number;
  district: DistrictId;
}

export interface ChunkLandscapeDecor {
  planters: PlanterPlacement[];
  climbing: ClimbingPlantPlacement[];
  walkways: WalkwayPlacement[];
  lights: AmbientLightPlacement[];
  waterFeatures: WaterFeaturePlacement[];
  accessories: GardenAccessoryPlacement[];
}

export interface LandscapeWorldData {
  planters: PlanterPlacement[];
  climbing: ClimbingPlantPlacement[];
  walkways: WalkwayPlacement[];
  lights: AmbientLightPlacement[];
  waterFeatures: WaterFeaturePlacement[];
  accessories: GardenAccessoryPlacement[];
  movableProps: MovableMicroPropSpec[];
  colliders: Prop[];
}

export function createEmptyChunkLandscape(): ChunkLandscapeDecor {
  return {
    planters: [],
    climbing: [],
    walkways: [],
    lights: [],
    waterFeatures: [],
    accessories: [],
  };
}

const PLANTER_MATS: readonly PlanterMaterial[] = [
  'terracotta',
  'concrete',
  'metal',
  'ceramic',
  'recycled_plastic',
];
const PLANTER_STYLES: readonly PlanterStyle[] = ['pot_round', 'pot_tall', 'trough', 'urn'];
const PLANT_SPECIES: readonly PlantSpecies[] = ['olive', 'shrub', 'flowers', 'grass', 'fern', 'lavender'];

/**
 * Construit toute la décoration paysagère de Blackowl (déterministe, vérifiée hors-route et hors-portes).
 */
export function buildLandscapeDecor(
  blocks: readonly CityBlock[],
  buildings: readonly BuildingSpec[],
  plazas: readonly PlazaSpec[],
  recreationZones: readonly RecreationZone[],
  roads: readonly RoadRect[],
  trees: readonly TreePlacement[]
): LandscapeWorldData {
  const planters: PlanterPlacement[] = [];
  const climbing: ClimbingPlantPlacement[] = [];
  const walkways: WalkwayPlacement[] = [];
  const lights: AmbientLightPlacement[] = [];
  const waterFeatures: WaterFeaturePlacement[] = [];
  const accessories: GardenAccessoryPlacement[] = [];
  const movableProps: MovableMicroPropSpec[] = [];
  const colliders: Prop[] = [];

  const nonParkRecs = recreationZones.filter((rz) => rz.kind !== 'courtyard_park');

  const isSpotClear = (x: number, z: number, pad = 1.0, ignoreBuildings = false): boolean => {
    if (isInHarborWater(x, z, pad + 1.0)) return false;
    if (isInPlayerDriveway(x, z, pad + 0.6)) return false;
    if (
      x >= PLAYER_HOUSE_LOT.minX - pad &&
      x <= PLAYER_HOUSE_LOT.maxX + pad &&
      z >= PLAYER_HOUSE_LOT.minZ - pad &&
      z <= PLAYER_HOUSE_LOT.maxZ + pad
    ) {
      return false;
    }
    for (const r of roads) {
      if (Math.abs(x - r.x) < r.w / 2 + pad && Math.abs(z - r.z) < r.d / 2 + pad) return false;
    }
    for (const rz of nonParkRecs) {
      if (Math.abs(x - rz.x) < rz.w / 2 + pad && Math.abs(z - rz.z) < rz.d / 2 + pad) return false;
    }
    for (const b of buildings) {
      if (!ignoreBuildings && Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) {
        return false;
      }
      // Couloir strictement dégagé devant les portes d'entrée visitables
      if (b.enterable) {
        const doorX = b.x;
        const doorZ = b.z + b.d / 2 + 1.4;
        if (Math.hypot(x - doorX, z - doorZ) < 2.6 + pad * 0.5) return false;
      }
    }
    return true;
  };

  let seq = 0;
  let movableId = 1;

  const pushPlanter = (
    x: number,
    z: number,
    district: DistrictId,
    style?: PlanterStyle,
    mat?: PlanterMaterial,
    plant?: PlantSpecies,
    rotY = 0
  ) => {
    if (!isSpotClear(x, z, 0.7)) return;
    const i = seq++;
    const st = style ?? PLANTER_STYLES[i % PLANTER_STYLES.length];
    const m = mat ?? PLANTER_MATS[(i * 3 + district.length) % PLANTER_MATS.length];
    const pl = plant ?? PLANT_SPECIES[(i * 5 + district.length) % PLANT_SPECIES.length];
    const w = st === 'trough' ? 1.55 : st === 'urn' ? 0.85 : st === 'pot_tall' ? 0.68 : 0.78;
    const d = st === 'trough' ? 0.68 : w;
    const h = st === 'pot_tall' ? 0.92 : st === 'urn' ? 0.78 : st === 'trough' ? 0.58 : 0.54;
    planters.push({ x, z, w, d, h, rotY, style: st, material: m, plant: pl, district });
    colliders.push({
      kind: 'planter',
      x,
      z,
      w: Math.max(0.68, w + 0.1),
      d: Math.max(0.68, d + 0.1),
      h: h + 0.65,
      rotY,
      obb: Math.abs(Math.sin(rotY)) > 1e-4 && Math.abs(Math.cos(rotY)) > 1e-4,
      collisionOnly: true,
      district,
    });
  };

  // ── 1. LES 6 PLACES PUBLIQUES : points d'eau, salons abrités (claustras + tapis), guirlandes, sculptures, pas japonais ──
  for (let pIdx = 0; pIdx < plazas.length; pIdx++) {
    const pl = plazas[pIdx];
    const d = pl.district;

    // Point d'eau signature sur chaque place (3 matériaux : pierre naturelle, métal, résine)
    const waterMat: WaterFeatureMaterial =
      d === 'owl' || d === 'sylva'
        ? 'natural_stone'
        : d === 'apex_chantier' || d === 'port_aigue'
          ? 'metal'
          : 'resin';
    const waterKind: WaterFeatureKind =
      d === 'apex_chantier' || d === 'braise'
        ? 'mirror_basin'
        : d === 'sylva' || d === 'port_aigue'
          ? 'cascade_basin'
          : 'fountain_tiered';
    const waterR = pl.hasFountain ? 2.85 : 2.55;
    waterFeatures.push({
      id: `water-${pl.id}`,
      kind: waterKind,
      material: waterMat,
      x: pl.x,
      z: pl.z,
      radius: waterR,
      district: d,
    });
    // Si la place n'avait pas encore de collider de fontaine, on ajoute celui du bassin
    if (!pl.hasFountain) {
      colliders.push({
        kind: 'fountain',
        x: pl.x,
        z: pl.z,
        w: waterR * 1.9,
        d: waterR * 1.9,
        h: 1.4,
        collisionOnly: true,
        district: d,
      });
    }

    // Allées en pas japonais + gravier menant vers le bassin depuis les 4 points cardinaux
    const halfW = pl.w / 2;
    const halfD = pl.d / 2;
    walkways.push(
      { kind: 'stepping_stones', x: pl.x, z: pl.z - (halfD + waterR) * 0.5, length: halfD - waterR - 2.4, width: 1.7, rotY: Math.PI / 2, stoneCount: 7, district: d },
      { kind: 'stepping_stones', x: pl.x, z: pl.z + (halfD + waterR) * 0.5, length: halfD - waterR - 2.4, width: 1.7, rotY: Math.PI / 2, stoneCount: 7, district: d },
      { kind: 'gravel_path', x: pl.x - (halfW + waterR) * 0.5, z: pl.z, length: halfW - waterR - 3.2, width: 2.2, rotY: 0, stoneCount: 6, district: d },
      { kind: 'gravel_path', x: pl.x + (halfW + waterR) * 0.5, z: pl.z, length: halfW - waterR - 3.2, width: 2.2, rotY: 0, stoneCount: 6, district: d }
    );

    // Bordures en pierre naturelle sur les grands côtés de la place
    walkways.push(
      { kind: 'stone_border', x: pl.x, z: pl.z - halfD + 0.5, length: pl.w - 4, width: 0.45, rotY: 0, stoneCount: 16, district: d },
      { kind: 'stone_border', x: pl.x, z: pl.z + halfD - 0.5, length: pl.w - 4, width: 0.45, rotY: 0, stoneCount: 16, district: d }
    );

    // Salons de détente autour des bancs : tapis d'extérieur + claustras + panneaux décoratifs + photophores + lanternes
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bx = pl.x + sx * 10;
        const bz = pl.z + sz * 6;
        // Tapis d'extérieur sous chaque banc (séparation verticale stricte gérée dans landscape-decor)
        accessories.push({
          kind: 'outdoor_rug',
          x: bx,
          z: bz + (sz < 0 ? 0.55 : -0.55),
          w: 3.4,
          d: 2.3,
          h: 0.014,
          rotY: 0,
          district: d,
        });
        // Claustra ajouré derrière le banc pour couper le vent & structurer le coin repos
        const clX = bx;
        const clZ = bz + sz * 1.15;
        if (isSpotClear(clX, clZ, 0.5)) {
          accessories.push({
            kind: sx * sz > 0 ? 'claustra' : 'deco_panel',
            x: clX,
            z: clZ,
            w: 2.8,
            d: 0.18,
            h: 1.95,
            rotY: 0,
            district: d,
          });
          colliders.push({
            kind: 'barrier',
            x: clX,
            z: clZ,
            w: 2.8,
            d: 0.28,
            h: 1.95,
            collisionOnly: true,
            district: d,
          });
          // Plante grimpante / panneau végétal sur le claustra
          climbing.push({
            kind: sx > 0 ? 'clematis' : 'ivy',
            x: clX,
            y: 0.2,
            z: clZ - sz * 0.13,
            w: 2.4,
            h: 1.6,
            rotY: sz > 0 ? Math.PI : 0,
            district: d,
          });
        }
        // Trio de pots/bacs variés aux angles de la place
        const cornerX = pl.x + sx * (halfW - 5.2);
        const cornerZ = pl.z + sz * (halfD - 4.8);
        pushPlanter(cornerX, cornerZ, d, 'pot_tall', 'terracotta', 'olive');
        pushPlanter(cornerX - sx * 1.2, cornerZ + sz * 0.4, d, 'pot_round', 'ceramic', 'lavender');
        pushPlanter(cornerX + sx * 0.4, cornerZ - sz * 1.15, d, 'urn', 'recycled_plastic', 'fern');

        // Photophore & lanterne près des bancs et de la margelle de fontaine
        const lanX = bx + sx * 2.1;
        const bolX = pl.x + sx * 4.5;
        const bolZ = pl.z + sz * (halfD - 2.2);
        lights.push(
          { kind: 'photophore', x: pl.x + sx * (waterR + 0.55), y: 0.05, z: pl.z + sz * (waterR + 0.55), rotY: 0, district: d },
          { kind: 'lantern_post', x: lanX, y: 0, z: bz, rotY: 0, district: d },
          { kind: 'bollard', x: bolX, y: 0, z: bolZ, rotY: 0, district: d },
          { kind: 'spotlight', x: pl.x + sx * (waterR + 1.8), y: 0, z: pl.z + sz * 0.6, rotY: Math.atan2(-sz, -sx), district: d }
        );
        colliders.push(
          { kind: 'lamp', x: lanX, z: bz, w: 0.44, d: 0.44, h: 2.35, collisionOnly: true, district: d },
          { kind: 'barrier', x: bolX, z: bolZ, w: 0.36, d: 0.36, h: 0.85, collisionOnly: true, district: d }
        );

        // Micro-accessoires mobiles interactifs (petits pots / lanternes posées)
        if (isSpotClear(bx - sx * 1.65, bz, 0.35)) {
          movableProps.push({
            id: movableId++,
            kind: sx > 0 ? 'small_pot' : 'lantern_ground',
            x: bx - sx * 1.65,
            y: 0.05,
            z: bz,
            district: d,
          });
        }
      }
    }

    // Guirlandes lumineuses chaleureuses croisées au-dessus des deux zones de promenade
    lights.push(
      { kind: 'string_lights', x: pl.x - 12.5, y: 4.1, z: pl.z - 6, x2: pl.x + 12.5, z2: pl.z - 6, rotY: 0, district: d },
      { kind: 'string_lights', x: pl.x - 12.5, y: 4.1, z: pl.z + 6, x2: pl.x + 12.5, z2: pl.z + 6, rotY: 0, district: d }
    );

    // Sculptures signature (acier corten, métal, bois, céramique) + carillon + nichoir/mangeoire
    const sculptKinds: GardenAccessoryKind[] = [
      'sculpture_corten',
      'sculpture_metal',
      'sculpture_wood',
      'sculpture_ceramic',
    ];
    const sKind = sculptKinds[pIdx % sculptKinds.length];
    const sKind2 = sculptKinds[(pIdx + 2) % sculptKinds.length];
    const sc1X = pl.x - halfW + 4.4;
    const sc2X = pl.x + halfW - 4.4;
    if (isSpotClear(sc1X, pl.z, 1.1)) {
      accessories.push({ kind: sKind, x: sc1X, z: pl.z, w: 1.5, d: 1.5, h: 2.8, rotY: 0.35, district: d });
      lights.push({ kind: 'spotlight', x: sc1X + 1.3, y: 0, z: pl.z + 1.1, rotY: -2.4, district: d });
      colliders.push({ kind: 'sculpture', x: sc1X, z: pl.z, w: 1.35, d: 1.35, h: 2.5, rotY: 0.35, obb: true, collisionOnly: true, district: d });
    }
    if (isSpotClear(sc2X, pl.z, 1.1)) {
      accessories.push({ kind: sKind2, x: sc2X, z: pl.z, w: 1.5, d: 1.5, h: 2.6, rotY: -0.45, district: d });
      lights.push({ kind: 'spotlight', x: sc2X - 1.3, y: 0, z: pl.z - 1.1, rotY: 0.7, district: d });
      colliders.push({ kind: 'sculpture', x: sc2X, z: pl.z, w: 1.35, d: 1.35, h: 2.4, rotY: -0.45, obb: true, collisionOnly: true, district: d });
    }
    // Carillon éolien sur potence + mangeoire/nichoir sur chaque place
    accessories.push(
      { kind: 'wind_chime', x: pl.x - 5.6, z: pl.z - halfD + 3.2, w: 0.7, d: 0.7, h: 2.9, rotY: 0, district: d },
      { kind: 'bird_feeder', x: pl.x + 5.8, z: pl.z + halfD - 3.2, w: 0.65, d: 0.65, h: 1.75, rotY: 0.4, district: d },
      { kind: 'birdhouse', x: pl.x - 6.2, z: pl.z + halfD - 3.0, w: 0.55, d: 0.55, h: 2.35, rotY: -0.3, district: d }
    );
    colliders.push(
      { kind: 'lamp', x: pl.x - 5.6, z: pl.z - halfD + 3.2, w: 0.55, d: 0.55, h: 2.9, collisionOnly: true, district: d },
      { kind: 'planter', x: pl.x + 5.8, z: pl.z + halfD - 3.2, w: 0.55, d: 0.55, h: 1.75, collisionOnly: true, district: d },
      { kind: 'planter', x: pl.x - 6.2, z: pl.z + halfD - 3.0, w: 0.52, d: 0.52, h: 2.35, collisionOnly: true, district: d }
    );
  }

  // ── 2. COURS D'ÎLOTS JARDINÉES (`courtyard_park`) : allées végétales, pas japonais, bassins de cour, claustras, guirlandes ──
  const courtyardParks = recreationZones.filter((rz) => rz.kind === 'courtyard_park');
  for (let i = 0; i < courtyardParks.length; i++) {
    const pk = courtyardParks[i];
    const d = pk.district;

    // Pas japonais et bordures le long des deux allées croisées
    walkways.push(
      { kind: 'stepping_stones', x: pk.x, z: pk.z, length: Math.min(18, pk.w - 4), width: 1.8, rotY: 0, stoneCount: 9, district: d },
      { kind: 'stone_border', x: pk.x, z: pk.z - 1.35, length: Math.min(16, pk.w - 4), width: 0.28, rotY: 0, stoneCount: 10, district: d },
      { kind: 'stone_border', x: pk.x, z: pk.z + 1.35, length: Math.min(16, pk.w - 4), width: 0.28, rotY: 0, stoneCount: 10, district: d }
    );

    // 1 cour sur 2 reçoit un bassin zen / fontaine résine ou métal au centre
    if (i % 2 === 0 && isSpotClear(pk.x, pk.z, 1.8)) {
      const mat: WaterFeatureMaterial = i % 4 === 0 ? 'resin' : 'natural_stone';
      waterFeatures.push({
        id: `water-courtyard-${pk.id}`,
        kind: i % 4 === 0 ? 'mirror_basin' : 'cascade_basin',
        material: mat,
        x: pk.x,
        z: pk.z,
        radius: 1.75,
        district: d,
      });
      colliders.push({
        kind: 'fountain',
        x: pk.x,
        z: pk.z,
        w: 3.1,
        d: 3.1,
        h: 0.9,
        collisionOnly: true,
        district: d,
      });
    } else if (isSpotClear(pk.x, pk.z, 1.2)) {
      // Sinon sculpture centrale (corten, bois ou céramique) + projecteur
      const scKinds: GardenAccessoryKind[] = ['sculpture_corten', 'sculpture_wood', 'sculpture_ceramic', 'sculpture_metal'];
      accessories.push({
        kind: scKinds[i % scKinds.length],
        x: pk.x,
        z: pk.z,
        w: 1.3,
        d: 1.3,
        h: 2.3,
        rotY: i * 0.7,
        district: d,
      });
      colliders.push({
        kind: 'sculpture',
        x: pk.x,
        z: pk.z,
        w: 1.3,
        d: 1.3,
        h: 2.3,
        rotY: i * 0.7,
        obb: true,
        collisionOnly: true,
        district: d,
      });
      lights.push({ kind: 'spotlight', x: pk.x + 1.1, y: 0, z: pk.z + 1.0, rotY: -2.3, district: d });
    }

    // Guirlande lumineuse + bornes + claustra & tapis d'extérieur près des bancs du jardin
    lights.push(
      { kind: 'string_lights', x: pk.x - pk.w * 0.32, y: 3.7, z: pk.z - pk.d * 0.22, x2: pk.x + pk.w * 0.32, z2: pk.z + pk.d * 0.22, rotY: 0, district: d },
      { kind: 'bollard', x: pk.x - pk.w * 0.36, y: 0, z: pk.z + 1.5, rotY: 0, district: d },
      { kind: 'bollard', x: pk.x + pk.w * 0.36, y: 0, z: pk.z - 1.5, rotY: 0, district: d },
      { kind: 'lantern_ground', x: pk.x - pk.w * 0.25 + 1.4, y: 0.04, z: pk.z + pk.d * 0.24, rotY: 0, district: d }
    );
    accessories.push(
      { kind: 'outdoor_rug', x: pk.x - pk.w * 0.25, z: pk.z + pk.d * 0.24 - 0.35, w: 3.0, d: 2.0, h: 0.014, rotY: 0, district: d },
      { kind: 'wind_chime', x: pk.x + pk.w * 0.32, z: pk.z - pk.d * 0.28, w: 0.65, d: 0.65, h: 2.75, rotY: 0, district: d },
      { kind: i % 2 === 0 ? 'birdhouse' : 'bird_feeder', x: pk.x - pk.w * 0.34, z: pk.z - pk.d * 0.3, w: 0.55, d: 0.55, h: 2.1, rotY: 0.5, district: d }
    );
    colliders.push(
      { kind: 'barrier', x: pk.x - pk.w * 0.36, z: pk.z + 1.5, w: 0.34, d: 0.34, h: 0.85, collisionOnly: true, district: d },
      { kind: 'barrier', x: pk.x + pk.w * 0.36, z: pk.z - 1.5, w: 0.34, d: 0.34, h: 0.85, collisionOnly: true, district: d },
      { kind: 'lamp', x: pk.x + pk.w * 0.32, z: pk.z - pk.d * 0.28, w: 0.52, d: 0.52, h: 2.75, collisionOnly: true, district: d },
      { kind: 'planter', x: pk.x - pk.w * 0.34, z: pk.z - pk.d * 0.3, w: 0.52, d: 0.52, h: 2.1, collisionOnly: true, district: d }
    );

    const clX = pk.x + pk.w * 0.25;
    const clZ = pk.z - pk.d * 0.24 - 1.0;
    if (isSpotClear(clX, clZ, 0.5)) {
      accessories.push({ kind: 'claustra', x: clX, z: clZ, w: 2.5, d: 0.16, h: 1.8, rotY: 0, district: d });
      colliders.push({ kind: 'barrier', x: clX, z: clZ, w: 2.5, d: 0.28, h: 1.8, collisionOnly: true, district: d });
      climbing.push({ kind: 'green_wall', x: clX, y: 0.18, z: clZ + 0.12, w: 2.1, h: 1.45, rotY: 0, district: d });
    }

    // Jardinières & bacs variés aux coins de la cour
    pushPlanter(pk.x - pk.w * 0.34, pk.z + pk.d * 0.34, d, 'trough', 'concrete', 'grass');
    pushPlanter(pk.x + pk.w * 0.34, pk.z + pk.d * 0.34, d, 'pot_round', 'terracotta', 'flowers');
    pushPlanter(pk.x - pk.w * 0.34, pk.z - pk.d * 0.34, d, 'pot_tall', 'metal', 'fern');
    pushPlanter(pk.x + pk.w * 0.34, pk.z - pk.d * 0.34, d, 'urn', 'ceramic', 'lavender');

    if (i % 2 === 0 && isSpotClear(pk.x - pk.w * 0.25 - 1.5, pk.z + pk.d * 0.24, 0.35)) {
      movableProps.push({
        id: movableId++,
        kind: i % 4 === 0 ? 'small_pot' : 'lantern_ground',
        x: pk.x - pk.w * 0.25 - 1.5,
        y: 0.05,
        z: pk.z + pk.d * 0.24,
        district: d,
      });
    }
  }

  // ── 3. FAÇADES & DEVANTURES DE BÂTIMENTS : pots en duo, lierre, clématite, murs végétaux & suspensions ──
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    if (b.archetype === 'player_house') continue;
    const d = b.district;

    // Pots/jardinières encadrant proprement les devantures commerciales (toujours à ±3.2 m de la porte)
    if (b.enterable && b.w >= 10) {
      const frontZ = b.z + b.d / 2 + 1.1;
      const offsetX = Math.min(b.w * 0.36, 4.4);
      if (offsetX >= 2.9) {
        const matA = PLANTER_MATS[bi % PLANTER_MATS.length];
        const matB = PLANTER_MATS[(bi + 2) % PLANTER_MATS.length];
        pushPlanter(b.x - offsetX, frontZ, d, bi % 2 === 0 ? 'pot_tall' : 'trough', matA, bi % 3 === 0 ? 'olive' : 'flowers');
        pushPlanter(b.x + offsetX, frontZ, d, bi % 2 === 0 ? 'pot_round' : 'urn', matB, bi % 3 === 1 ? 'lavender' : 'shrub');
      }
      // Suspensions végétales / photophores sur cafés, boulangeries, boutiques, hôtels
      if (b.archetype === 'bakery_cafe' || b.archetype === 'restaurant' || b.archetype === 'shop' || b.archetype === 'hotel') {
        climbing.push(
          { kind: 'hanging_planter', x: b.x - Math.min(b.w * 0.3, 3.6), y: 2.85, z: b.z + b.d / 2 + 0.65, w: 0.6, h: 0.85, rotY: 0, district: d },
          { kind: 'hanging_planter', x: b.x + Math.min(b.w * 0.3, 3.6), y: 2.85, z: b.z + b.d / 2 + 0.65, w: 0.6, h: 0.85, rotY: 0, district: d }
        );
        lights.push(
          { kind: 'photophore', x: b.x - Math.min(b.w * 0.26, 3.1), y: 0.05, z: frontZ + 0.35, rotY: 0, district: d },
          { kind: 'photophore', x: b.x + Math.min(b.w * 0.26, 3.1), y: 0.05, z: frontZ + 0.35, rotY: 0, district: d }
        );
      }
    }

    // Plantes grimpantes (lierre, clématite) & murs végétaux sur façades latérales (jamais sur la porte)
    const vegetatedDistrict = d === 'sylva' || d === 'owl' || d === 'port_aigue';
    if ((vegetatedDistrict && bi % 2 === 0) || bi % 4 === 0) {
      const side = bi % 2 === 0 ? 1 : -1;
      const wallX = b.x + side * (b.w / 2 + 0.08);
      const wallKind: ClimbingKind =
        d === 'sylva'
          ? bi % 3 === 0
            ? 'green_wall'
            : 'ivy'
          : bi % 3 === 0
            ? 'clematis'
            : bi % 3 === 1
              ? 'green_wall'
              : 'ivy';
      climbing.push({
        kind: wallKind,
        x: wallX,
        y: 0.35,
        z: b.z + (bi % 3 - 1) * Math.min(2.4, b.d * 0.16),
        w: Math.min(4.2, b.d * 0.34),
        h: Math.min(5.2, Math.max(2.6, b.floors * 1.45)),
        rotY: side > 0 ? Math.PI / 2 : -Math.PI / 2,
        district: d,
      });
    }
  }

  // ── 4. ALLÉES VÉGÉTALES SUR BORDURES D'ÎLOTS & PROJECTEURS D'ARBRES ──
  for (let i = 0; i < blocks.length; i++) {
    const bl = blocks[i];
    const d = bl.district;
    // Bordure végétale + bornes le long de l'entrée sud/nord d'îlot
    if (i % 2 === 0 && isSpotClear(bl.midX, bl.inT + 2.4, 0.8)) {
      walkways.push({
        kind: 'gravel_path',
        x: bl.midX,
        z: bl.inT + 2.4,
        length: 8.5,
        width: 1.6,
        rotY: 0,
        stoneCount: 5,
        district: d,
      });
      lights.push(
        { kind: 'bollard', x: bl.midX - 4.4, y: 0, z: bl.inT + 1.5, rotY: 0, district: d },
        { kind: 'bollard', x: bl.midX + 4.4, y: 0, z: bl.inT + 1.5, rotY: 0, district: d }
      );
      colliders.push(
        { kind: 'barrier', x: bl.midX - 4.4, z: bl.inT + 1.5, w: 0.34, d: 0.34, h: 0.85, collisionOnly: true, district: d },
        { kind: 'barrier', x: bl.midX + 4.4, z: bl.inT + 1.5, w: 0.34, d: 0.34, h: 0.85, collisionOnly: true, district: d }
      );
      pushPlanter(bl.midX - 5.2, bl.inT + 2.4, d, 'trough', 'recycled_plastic', 'grass');
      pushPlanter(bl.midX + 5.2, bl.inT + 2.4, d, 'pot_round', 'terracotta', 'flowers');
    }
    // Cône / petit pot mobile occasionnel en bordure d'îlot chantier/port
    if ((d === 'apex_chantier' || d === 'port_aigue') && i % 3 === 0) {
      const cx = bl.midX + 8.5;
      const cz = bl.inB - 1.4;
      if (isSpotClear(cx, cz, 0.5)) {
        movableProps.push({
          id: movableId++,
          kind: 'cone',
          x: cx,
          y: 0.04,
          z: cz,
          district: d,
        });
      }
    }
  }

  // Projecteurs au sol éclairant une sélection d'arbres remarquables & nichoirs en bordure
  for (let ti = 0; ti < trees.length; ti += 7) {
    const tr = trees[ti];
    if (tr.kind === 'bush') continue;
    const sx = tr.x + 1.15;
    const sz = tr.z + 0.95;
    if (isSpotClear(sx, sz, 0.45)) {
      lights.push({ kind: 'spotlight', x: sx, y: 0, z: sz, rotY: -2.4, district: tr.district });
    }
    if ((tr.district === 'sylva' || tr.district === 'owl') && ti % 21 === 0 && isSpotClear(tr.x - 1.0, tr.z + 0.9, 0.45)) {
      accessories.push({
        kind: ti % 42 === 0 ? 'birdhouse' : 'bird_feeder',
        x: tr.x - 1.0,
        z: tr.z + 0.9,
        w: 0.55,
        d: 0.55,
        h: 2.15,
        rotY: (ti % 6) * 0.6,
        district: tr.district,
      });
      colliders.push({
        kind: 'planter',
        x: tr.x - 1.0,
        z: tr.z + 0.9,
        w: 0.52,
        d: 0.52,
        h: 2.15,
        collisionOnly: true,
        district: tr.district,
      });
    }
  }

  return {
    planters,
    climbing,
    walkways,
    lights,
    waterFeatures,
    accessories,
    movableProps,
    colliders,
  };
}
