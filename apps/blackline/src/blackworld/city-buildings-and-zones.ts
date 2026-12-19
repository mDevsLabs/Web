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
  type LotSlot,
  lotBounds,
  PLAZA_ADJACENT_LANDMARKS,
  PLAZA_BLOCK_KEYS,
  PRELAID_ROUNDABOUTS,
  RECREATION_BLOCK_KEYS,
  type RecreationKind,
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

/** Génère la liste fixe des bâtiments (landmarks visitables + immeubles d'îlot par parcelle exacte). */
export function buildPrelaidBuildings(blocks: readonly CityBlock[]): BuildingSpec[] {
  const blockMap = new Map<string, CityBlock>();
  for (const b of blocks) blockMap.set(`${b.ix},${b.iz}`, b);

  const buildings: BuildingSpec[] = [...PLAZA_ADJACENT_LANDMARKS];
  const occupiedSlots = new Set<string>();

  for (const spec of SLOT_LANDMARKS) {
    const key = `${spec.ix},${spec.iz}`;
    const blk = blockMap.get(key);
    if (!blk) continue;
    const slotKey = `${key}:${spec.slot}`;
    occupiedSlots.add(slotKey);
    const bounds = lotBounds(blk, spec.slot);
    const bx = spec.overrideX ?? bounds.x;
    const bz = spec.overrideZ ?? bounds.z;
    buildings.push({
      id: spec.id,
      name: spec.name,
      archetype: spec.archetype,
      district: districtAt(bx, bz),
      x: bx,
      z: bz,
      w: spec.w,
      d: spec.d,
      floors: spec.floors,
      enterable: true,
      color: spec.color,
      accent: spec.accent,
      facadeStyle: spec.facadeStyle,
      awningColor: spec.awningColor,
      hasBalconies: spec.hasBalconies,
    });
  }

  // Immeubles d'îlot pré-disposés dans toutes les parcelles restantes des îlots ordinaires
  // Inclut ~18 gratte-ciels (10–18 étages) et formes architecturales variées (gradins, cylindres, podium, L, toits en pente, dômes)
  const slots: LotSlot[] = ['nw', 'ne', 'sw', 'se'];
  for (const blk of blocks) {
    const key = `${blk.ix},${blk.iz}`;
    if (PLAZA_BLOCK_KEYS.has(key) || RECREATION_BLOCK_KEYS.has(key)) continue;
    for (let sIdx = 0; sIdx < slots.length; sIdx++) {
      const slot = slots[sIdx];
      if (occupiedSlots.has(`${key}:${slot}`)) continue;
      const hash = (blk.ix * 31 + blk.iz * 17 + sIdx * 13) >>> 0;
      const bounds = lotBounds(blk, slot);
      const district = districtAt(bounds.x, bounds.z);
      const isSkyscraperZone =
        district === 'owl' ||
        district === 'apex_chantier' ||
        district === 'givremur' ||
        (blk.ix >= 6 && blk.iz >= 6);
      const makeSkyscraper = isSkyscraperZone && hash % 7 === 0;
      const pool = INFILL_ARCHETYPES[district];
      const archetype: BuildingArchetype = makeSkyscraper ? 'skyscraper' : pool[hash % pool.length];
      const palettes = DISTRICT_PALETTES[district];
      const pal = palettes[(hash + 3) % palettes.length];
      const w = makeSkyscraper ? 18 + (hash % 3) * 2 : 15 + (hash % 5) * 2;
      const d = makeSkyscraper ? 18 + ((hash >> 2) % 3) * 2 : 13 + ((hash >> 2) % 4) * 2;
      const floors = makeSkyscraper
        ? 10 + (hash % 9)
        : archetype === 'office' || archetype === 'hotel'
          ? 3 + (hash % 4)
          : archetype === 'construction'
            ? 2 + (hash % 3)
            : 2 + (hash % 2);
      const shape: BuildingShape = makeSkyscraper
        ? (['stepped_tower', 'cylinder_tower', 'podium_tower'] as const)[hash % 3]
        : archetype === 'greenhouse'
          ? 'dome'
          : archetype === 'residential' || archetype === 'bakery_cafe' || archetype === 'restaurant'
            ? hash % 3 === 0
              ? 'gable_roof'
              : hash % 3 === 1
                ? 'l_shape'
                : 'box'
            : archetype === 'office' || archetype === 'hotel'
              ? hash % 3 === 0
                ? 'podium_tower'
                : hash % 3 === 1
                  ? 'stepped_tower'
                  : 'l_shape'
              : 'box';
      buildings.push({
        id: `blk-${blk.ix}-${blk.iz}-${slot}`,
        name: makeSkyscraper
          ? `TOUR ${district.toUpperCase()} · ${blk.ix}${blk.iz}`
          : `${district.toUpperCase()} · ÎLOT ${blk.ix}-${blk.iz}`,
        archetype,
        district,
        x: bounds.x,
        z: bounds.z,
        w,
        d,
        floors,
        enterable: false,
        color: pal.color,
        accent: pal.accent,
        facadeStyle: makeSkyscraper && hash % 2 === 0 ? 'glass' : pal.style,
        shape,
        awningColor: makeSkyscraper ? undefined : pal.awning,
        hasBalconies: makeSkyscraper ? false : pal.balconies,
      });
    }
  }

  return buildings;
}

/**
 * Construit les complexes sportifs, stades (foot, basket, handball, tennis),
 * skatepark, aires de jeux pour enfants et jardins de cours d'îlots (zéro espace nu).
 */
export function buildPrelaidRecreationZones(blocks: readonly CityBlock[]): RecreationZone[] {
  const zones: RecreationZone[] = [];
  const blockMap = new Map<string, CityBlock>();
  for (const b of blocks) blockMap.set(`${b.ix},${b.iz}`, b);

  // 1. Îlot 3,1 : GRAND STADE DE FOOTBALL + aire de jeux & fitness périphérique
  const bFoot = blockMap.get('3,1');
  if (bFoot) {
    zones.push(
      {
        id: 'rec-football-stadium',
        name: 'STADE DE FOOTBALL BLACKOWL',
        kind: 'football_stadium',
        x: bFoot.midX,
        z: bFoot.midZ - 8,
        w: 76,
        d: 52,
        district: bFoot.district,
      },
      {
        id: 'rec-stadium-playground',
        name: 'AIRE DE JEUX DU STADE',
        kind: 'playground',
        x: bFoot.midX - 20,
        z: bFoot.midZ + 33,
        w: 22,
        d: 16,
        district: bFoot.district,
      },
      {
        id: 'rec-stadium-fitness',
        name: 'PARC FITNESS DU STADE',
        kind: 'fitness_park',
        x: bFoot.midX + 18,
        z: bFoot.midZ + 33,
        w: 22,
        d: 16,
        district: bFoot.district,
      }
    );
  }

  // 2. Îlot 4,2 : COMPLEXE SPORTIF NORD (Basketball + Handball + Tennis + Jeux enfants)
  const bNorth = blockMap.get('4,2');
  if (bNorth) {
    zones.push(
      {
        id: 'rec-north-basket',
        name: 'TERRAIN DE BASKETBALL NORD',
        kind: 'basketball_court',
        x: bNorth.midX - 22,
        z: bNorth.midZ - 20,
        w: 30,
        d: 18,
        district: bNorth.district,
      },
      {
        id: 'rec-north-handball',
        name: 'TERRAIN DE HANDBALL NORD',
        kind: 'handball_court',
        x: bNorth.midX + 20,
        z: bNorth.midZ - 20,
        w: 34,
        d: 20,
        district: bNorth.district,
      },
      {
        id: 'rec-north-tennis',
        name: 'COURT DE TENNIS OWL',
        kind: 'tennis_court',
        x: bNorth.midX - 22,
        z: bNorth.midZ + 20,
        w: 28,
        d: 16,
        district: bNorth.district,
      },
      {
        id: 'rec-north-play',
        name: 'AIRE DE JEUX POUR ENFANTS NORD',
        kind: 'playground',
        x: bNorth.midX + 20,
        z: bNorth.midZ + 20,
        w: 26,
        d: 18,
        district: bNorth.district,
      }
    );
  }

  // 3. Îlot 3,5 : PARC FAMILIAL OWL SUD (Basketball + Tennis + Grand parc enfants + Fitness)
  const bOwlS = blockMap.get('3,5');
  if (bOwlS) {
    zones.push(
      {
        id: 'rec-owls-basket',
        name: 'TERRAIN DE BASKETBALL OWL SUD',
        kind: 'basketball_court',
        x: bOwlS.midX - 21,
        z: bOwlS.midZ - 20,
        w: 30,
        d: 18,
        district: bOwlS.district,
      },
      {
        id: 'rec-owls-play',
        name: 'GRAND PARC DE JEUX ENFANTS',
        kind: 'playground',
        x: bOwlS.midX + 21,
        z: bOwlS.midZ - 20,
        w: 28,
        d: 20,
        district: bOwlS.district,
      },
      {
        id: 'rec-owls-tennis',
        name: 'COURT DE TENNIS SUD',
        kind: 'tennis_court',
        x: bOwlS.midX - 21,
        z: bOwlS.midZ + 20,
        w: 28,
        d: 16,
        district: bOwlS.district,
      },
      {
        id: 'rec-owls-fitness',
        name: 'ESPACE PING-PONG & STREET-WORKOUT',
        kind: 'fitness_park',
        x: bOwlS.midX + 21,
        z: bOwlS.midZ + 20,
        w: 26,
        d: 18,
        district: bOwlS.district,
      }
    );
  }

  // 4. Îlot 2,6 : PARC DES SPORTS & SKATEPARK SUD (Handball + Skatepark + Basketball + Jeux)
  const bSouth = blockMap.get('2,6');
  if (bSouth) {
    zones.push(
      {
        id: 'rec-south-handball',
        name: 'TERRAIN DE HANDBALL SUD',
        kind: 'handball_court',
        x: bSouth.midX - 20,
        z: bSouth.midZ - 20,
        w: 34,
        d: 20,
        district: bSouth.district,
      },
      {
        id: 'rec-south-skate',
        name: 'SKATEPARK DE BLACKOWL',
        kind: 'skatepark',
        x: bSouth.midX + 22,
        z: bSouth.midZ - 20,
        w: 28,
        d: 20,
        district: bSouth.district,
      },
      {
        id: 'rec-south-basket',
        name: 'TERRAIN DE BASKETBALL PORT',
        kind: 'basketball_court',
        x: bSouth.midX - 20,
        z: bSouth.midZ + 20,
        w: 30,
        d: 18,
        district: bSouth.district,
      },
      {
        id: 'rec-south-play',
        name: 'AIRE DE JEUX ENFANTS SUD',
        kind: 'playground',
        x: bSouth.midX + 22,
        z: bSouth.midZ + 20,
        w: 26,
        d: 18,
        district: bSouth.district,
      }
    );
  }

  // 5. Îlot 7,2 : PARC BORÉAL & APEX (Basketball + Handball + Jeux + Fitness)
  const bEast = blockMap.get('7,2');
  if (bEast) {
    zones.push(
      {
        id: 'rec-east-basket',
        name: 'TERRAIN DE BASKETBALL EST',
        kind: 'basketball_court',
        x: bEast.midX - 21,
        z: bEast.midZ - 19,
        w: 30,
        d: 18,
        district: bEast.district,
      },
      {
        id: 'rec-east-handball',
        name: 'TERRAIN DE HANDBALL EST',
        kind: 'handball_court',
        x: bEast.midX + 20,
        z: bEast.midZ - 19,
        w: 34,
        d: 20,
        district: bEast.district,
      },
      {
        id: 'rec-east-play',
        name: 'AIRE DE JEUX ENFANTS EST',
        kind: 'playground',
        x: bEast.midX - 20,
        z: bEast.midZ + 20,
        w: 26,
        d: 18,
        district: bEast.district,
      },
      {
        id: 'rec-east-fitness',
        name: 'AIRE FITNESS & PING-PONG EST',
        kind: 'fitness_park',
        x: bEast.midX + 20,
        z: bEast.midZ + 20,
        w: 26,
        d: 18,
        district: bEast.district,
      }
    );
  }

  // 6. Jardins paysagers, pelouses, terrains de volley/multisport et micro-aires de jeux au cœur de CHAQUE îlot ordinaire
  for (const b of blocks) {
    const key = `${b.ix},${b.iz}`;
    if (PLAZA_BLOCK_KEYS.has(key) || RECREATION_BLOCK_KEYS.has(key)) continue;
    const h = (b.ix * 19 + b.iz * 23) % 10;
    const kind: RecreationKind =
      h === 0
        ? 'playground'
        : h === 1
          ? 'fitness_park'
          : h === 2
            ? 'volleyball_court'
            : h === 3
              ? 'multisport_court'
              : 'courtyard_park';
    const label =
      kind === 'playground'
        ? 'SQUARE ENFANTS'
        : kind === 'fitness_park'
          ? 'SQUARE FITNESS'
          : kind === 'volleyball_court'
            ? 'TERRAIN DE VOLLEY URBAIN'
            : kind === 'multisport_court'
              ? 'CITY-STADE MULTISPORT'
              : 'JARDIN D’ÎLOT';
    zones.push({
      id: `rec-yard-${b.ix}-${b.iz}`,
      name: label,
      kind,
      x: b.midX,
      z: b.midZ,
      w: kind === 'courtyard_park' ? 18 : kind === 'volleyball_court' || kind === 'multisport_court' ? 18 : 15,
      d: kind === 'courtyard_park' ? 18 : 14,
      district: b.district,
    });
  }

  return zones;
}

