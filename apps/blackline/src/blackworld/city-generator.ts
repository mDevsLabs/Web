/**
 * ============================================================================
 * ASSEMBLEUR DE LA MÉTROPOLE BLACKOWL 3.0 (PLAN ORTHOGONAL FIXE · 6 QUARTIERS)
 * ============================================================================
 *
 * Assemble de façon 100 % déterministe la ville complète à partir du plan
 * directeur orthogonal pré-disposé (`./city-layout.ts`) :
 *  - Zéro génération aléatoire d'immeubles, de routes ou d'arbres ;
 *  - Grille 8 × 8 îlots sans recouvrement route/trottoir/bâtiment/place ;
 *  - Colliders physiques complets (bâtiments visitables, quai portuaire, mobilier) ;
 *  - Graphe de navigation macro orthogonal typé (coins d'îlots, places, devantures).
 */

import { circleBlocked, visible } from '../math.ts';
import type { MapData, Prop } from '../types.ts';
import {
  buildBuildingColliders,
  buildingInteraction,
  type BuildingInteraction,
  type BuildingSpec,
} from './buildings-data.ts';
import {
  buildBlockSidewalks,
  buildCrosswalks,
  buildOrthogonalRoads,
  buildPrelaidBuildings,
  buildPrelaidCars,
  buildPrelaidLamps,
  buildPrelaidRecreationZones,
  buildPrelaidRoundabouts,
  buildPrelaidTrafficLights,
  buildPrelaidTrees,
  buildPrelaidUrbanProps,
  buildRecreationColliders,
  CITY_PLAZAS,
  getCityBlocks,
  SIDEWALK_W,
  vehicleFootprint,
  type CarPlacement,
  type CrosswalkStrip,
  type LampPlacement,
  type PlazaSpec,
  type RecreationZone,
  type RoadRect,
  type RoundaboutSpec,
  type SidewalkRect,
  type TrafficLightPlacement,
  type TreePlacement,
} from './city-layout.ts';
import {
  BLACKOWL_SIZE,
  CHUNK_GRID_HALF,
  CHUNK_SIZE,
  CHUNKS_PER_AXIS,
  districtAt,
  DISTRICTS,
} from './districts.ts';
import { getBiomeLayouts, type BiomeLayoutData, type BiomePropSpec, type GrassTuftPlacement } from './biome-layouts.ts';
import { terrainHeightAt } from './terrain.ts';
import {
  buildLandscapeDecor,
  createEmptyChunkLandscape,
  type ChunkLandscapeDecor,
  type LandscapeWorldData,
} from './landscape-layout.ts';
import type { DistrictId } from '../types.ts';
import { flavorColliders, planDistrictFlavor } from './flavor-layout.ts';
import { crossesPlayerHousePerimeter, PLAYER_HOUSE_ID, PLAYER_HOUSE_LOT } from './player-house-layout.ts';
import { buildCitySeats, type SeatSpot } from './seating.ts';
import {
  BUS_BULB_HEIGHT,
  getBusNetwork,
  type BusNetworkData,
} from './bus-layout.ts';
import {
  getTramNetwork,
  PLATFORM_HEIGHT,
  type TramNetworkData,
} from './tram-layout.ts';
import {
  createLogisticsNetwork,
  WAREHOUSE_HUB,
  type LogisticsNetworkData,
} from './truck-layout.ts';

export type { SeatSpot } from './seating.ts';

export type {
  CarPlacement,
  CrosswalkStrip,
  LampPlacement,
  PlazaSpec,
  RecreationZone,
  RoadRect,
  RoundaboutSpec,
  SidewalkRect,
  TrafficLightPlacement,
  TreePlacement,
} from './city-layout.ts';

export interface MacroNavNode {
  id: number;
  x: number;
  z: number;
  district: DistrictId;
  neighbors: number[];
  buildingId?: string;
  tag?: 'sidewalk' | 'plaza' | 'shop_front' | 'building_door' | 'tram_platform' | 'bus_stop';
}

export interface ChunkContent {
  cx: number;
  cz: number;
  key: string;
  centerX: number;
  centerZ: number;
  district: DistrictId;
  buildings: BuildingSpec[];
  buildingColliders: Map<string, Prop[]>;
  staticProps: Prop[];
  cars: CarPlacement[];
  trafficLights: TrafficLightPlacement[];
  trees: TreePlacement[];
  lamps: LampPlacement[];
  plazas: PlazaSpec[];
  roundabouts: RoundaboutSpec[];
  recreationZones: RecreationZone[];
  landscape: ChunkLandscapeDecor;
  biomeProps: BiomePropSpec[];
  biomeGrass: GrassTuftPlacement[];
}

export interface BlackowlCityData {
  map: MapData;
  buildings: BuildingSpec[];
  interactions: BuildingInteraction[];
  chunks: Map<string, ChunkContent>;
  navNodes: MacroNavNode[];
  trees: TreePlacement[];
  lamps: LampPlacement[];
  cars: CarPlacement[];
  trafficLights: TrafficLightPlacement[];
  plazas: PlazaSpec[];
  roundabouts: RoundaboutSpec[];
  recreationZones: RecreationZone[];
  roads: RoadRect[];
  sidewalks: SidewalkRect[];
  crosswalks: CrosswalkStrip[];
  landscape: LandscapeWorldData;
  seats: SeatSpot[];
  tramNetwork: TramNetworkData;
  busNetwork: BusNetworkData;
  logisticsNetwork: LogisticsNetworkData;
  biome: BiomeLayoutData;
}

export function chunkCoords(x: number, z: number): { cx: number; cz: number; key: string } {
  const cx = Math.max(0, Math.min(CHUNKS_PER_AXIS - 1, Math.floor((x + CHUNK_GRID_HALF) / CHUNK_SIZE)));
  const cz = Math.max(0, Math.min(CHUNKS_PER_AXIS - 1, Math.floor((z + CHUNK_GRID_HALF) / CHUNK_SIZE)));
  return { cx, cz, key: `${cx},${cz}` };
}

let cachedCity: BlackowlCityData | null = null;

/**
 * Assemble (et met en cache) la métropole Blackowl et ses 4 grands biomes cardinaux (1 700 × 1 700 m).
 */
export function getBlackowlCity(): BlackowlCityData {
  if (cachedCity) return cachedCity;

  const biome = getBiomeLayouts();
  const blocks = getCityBlocks();
  const buildings = [...buildPrelaidBuildings(blocks), ...biome.buildings];
  const roads = buildOrthogonalRoads();
  const sidewalks = buildBlockSidewalks(blocks);
  const crosswalks = buildCrosswalks();
  const cars = buildPrelaidCars();
  const lamps = buildPrelaidLamps(blocks);
  const trafficLights = buildPrelaidTrafficLights();
  const roundabouts = buildPrelaidRoundabouts();
  const recreationZones = buildPrelaidRecreationZones(blocks);
  const trees = [...buildPrelaidTrees(blocks, buildings, recreationZones), ...biome.trees];
  const urbanProps = buildPrelaidUrbanProps(blocks, buildings);
  const landscape = buildLandscapeDecor(blocks, buildings, CITY_PLAZAS, recreationZones, roads, trees);
  const tramNetwork = getTramNetwork();
  const busNetwork = getBusNetwork();
  const logisticsNetwork = createLogisticsNetwork(buildings);

  // Grille complète des 324 chunks (18 × 18 de 100 m couvrant [-900, +900]²)
  const chunks = new Map<string, ChunkContent>();
  for (let cz = 0; cz < CHUNKS_PER_AXIS; cz++) {
    for (let cx = 0; cx < CHUNKS_PER_AXIS; cx++) {
      const centerX = -CHUNK_GRID_HALF + (cx + 0.5) * CHUNK_SIZE;
      const centerZ = -CHUNK_GRID_HALF + (cz + 0.5) * CHUNK_SIZE;
      const key = `${cx},${cz}`;
      chunks.set(key, {
        cx,
        cz,
        key,
        centerX,
        centerZ,
        district: districtAt(centerX, centerZ),
        buildings: [],
        buildingColliders: new Map(),
        staticProps: [],
        cars: [],
        trafficLights: [],
        trees: [],
        lamps: [],
        plazas: [],
        roundabouts: [],
        recreationZones: [],
        landscape: createEmptyChunkLandscape(),
        biomeProps: [],
        biomeGrass: [],
      });
    }
  }

  const allProps: Prop[] = [];
  const interactions: BuildingInteraction[] = [];

  for (const b of buildings) {
    const { key } = chunkCoords(b.x, b.z);
    const ch = chunks.get(key)!;
    ch.buildings.push(b);
    const cols = buildBuildingColliders(b);
    ch.buildingColliders.set(b.id, cols);
    for (const c of cols) allProps.push(c);
    const inter = buildingInteraction(b);
    if (inter) interactions.push(inter);
  }

  for (const pl of CITY_PLAZAS) {
    chunks.get(chunkCoords(pl.x, pl.z).key)!.plazas.push(pl);
  }

  for (const rb of roundabouts) {
    chunks.get(chunkCoords(rb.x, rb.z).key)!.roundabouts.push(rb);
    // Îlot central solide du rond-point (empêche véhicules et joueurs de traverser la fontaine)
    const islandBoxSize = Math.round(rb.islandRadius * 1.62 * 100) / 100;
    allProps.push({
      kind: 'roundabout_island',
      x: rb.x,
      z: rb.z,
      w: islandBoxSize,
      d: islandBoxSize,
      h: 2.6,
      collisionOnly: true,
      district: rb.district,
    });
    if (rb.hasFountain) {
      landscape.waterFeatures.push({
        id: `wf-${rb.id}`,
        x: rb.x,
        z: rb.z,
        radius: Math.max(1.2, rb.islandRadius * 0.56),
        kind: 'fountain_tiered',
        material: rb.district === 'apex_chantier' ? 'metal' : rb.district === 'givremur' ? 'resin' : 'natural_stone',
        district: rb.district,
      });
    }
  }

  for (const rz of recreationZones) {
    chunks.get(chunkCoords(rz.x, rz.z).key)!.recreationZones.push(rz);
  }
  for (const col of buildRecreationColliders(recreationZones)) {
    allProps.push(col);
  }

  for (const p of urbanProps) {
    allProps.push(p);
    chunks.get(chunkCoords(p.x, p.z).key)!.staticProps.push(p);
  }

  // Quais de tramway Lignes T1 & T2 (plateformes surélevées 0,34 m marchables avec rampes d'accès aux extrémités)
  // + butoirs hydrauliques de fin de voie dans les 4 gares terminus.
  for (const st of tramNetwork.allStops) {
    for (const pl of st.platforms) {
      allProps.push({
        kind: 'platform',
        x: pl.x,
        z: pl.z,
        w: pl.w,
        d: pl.d,
        h: PLATFORM_HEIGHT,
        topWalkable: true,
        collisionOnly: true,
        district: st.district,
      });
      // Rampes douces (marche intermédiaire 0,17 m) aux deux extrémités pour monter à pied sans sauter
      const halfSpan = (st.axis === 'x' ? pl.w : pl.d) / 2 + 0.9;
      for (const endSign of [-1, 1] as const) {
        allProps.push({
          kind: 'platform',
          x: st.axis === 'x' ? pl.x + endSign * halfSpan : pl.x,
          z: st.axis === 'z' ? pl.z + endSign * halfSpan : pl.z,
          w: st.axis === 'x' ? 1.8 : pl.w,
          d: st.axis === 'z' ? 1.8 : pl.d,
          h: PLATFORM_HEIGHT * 0.5,
          topWalkable: true,
          collisionOnly: true,
          district: st.district,
        });
      }
      // Colliders physiques solides de l'abri vitré, distributeur et totem sur la bordure arrière du quai
      if (!st.isTerminus) {
        const isX = st.axis === 'x';
        const backShift = -(st.platformWidth / 2 - 0.22);
        const backX = pl.x + pl.faceX * backShift;
        const backZ = pl.z + pl.faceZ * backShift;
        allProps.push({
          kind: 'shelter',
          x: backX,
          z: backZ,
          w: isX ? 12.4 : 0.34,
          d: isX ? 0.34 : 12.4,
          h: 2.75,
          y: PLATFORM_HEIGHT,
          collisionOnly: true,
          district: st.district,
        });
        // Distributeur de billets + Totem lumineux aux extrémités arrière du quai
        const ticketOff = 8.4;
        allProps.push({
          kind: 'kiosk',
          x: backX + (isX ? ticketOff : 0),
          z: backZ + (isX ? 0 : ticketOff),
          w: isX ? 0.9 : 0.62,
          d: isX ? 0.62 : 0.9,
          h: 1.95,
          y: PLATFORM_HEIGHT,
          collisionOnly: true,
          district: st.district,
        });
        allProps.push({
          kind: 'pole',
          x: backX + (isX ? -9.5 : 0),
          z: backZ + (isX ? 0 : -9.5),
          w: 0.36,
          d: 0.36,
          h: 3.1,
          y: PLATFORM_HEIGHT,
          collisionOnly: true,
          district: st.district,
        });
      }
    }
  }
  // Colliders physiques des mâts de feux R24 aux croisements tramway
  for (const cr of tramNetwork.crossings) {
    for (const side of [-1, 1] as const) {
      const mx = cr.tramAxis === 'x' ? cr.x + side * 6.2 : cr.x + side * 4.1;
      const mz = cr.tramAxis === 'z' ? cr.z + side * 6.2 : cr.z + side * 4.1;
      allProps.push({
        kind: 'pole',
        x: mx,
        z: mz,
        w: 0.34,
        d: 0.34,
        h: 4.1,
        collisionOnly: true,
        district: cr.district,
      });
    }
  }
  for (const dp of tramNetwork.allDepots) {
    for (const sd of dp.sidings) {
      allProps.push({
        kind: 'barrier',
        x: sd.bufferX,
        z: sd.bufferZ,
        w: 1.2,
        d: 2.0,
        h: 1.15,
        collisionOnly: true,
        district: dp.district,
      });
    }
  }

  // Avancées de trottoir des arrêts de bus (bus bulbs 0,22 m marchables) & guichets des 2 Gares Routières
  for (const st of busNetwork.stops) {
    if (st.isStation) continue;
    for (const bulb of st.bulbs) {
      allProps.push({
        kind: 'platform',
        x: bulb.x,
        z: bulb.z,
        w: bulb.w,
        d: bulb.d,
        h: BUS_BULB_HEIGHT,
        topWalkable: true,
        collisionOnly: true,
        district: st.district,
      });
      // Collider physique de l'abribus vitré (fond d'avancée, laisse la zone d'attente 100 % libre)
      const isX = st.axis === 'x';
      const backSignX = bulb.faceX !== 0 ? -Math.sign(bulb.faceX) : 0;
      const backSignZ = bulb.faceZ !== 0 ? -Math.sign(bulb.faceZ) : 0;
      const bulbDepth = isX ? bulb.d : bulb.w;
      const backOff = bulbDepth * 0.5 - 0.55;
      allProps.push({
        kind: 'shelter',
        x: bulb.x + backSignX * backOff,
        z: bulb.z + backSignZ * backOff,
        w: isX ? 4.8 : 0.42,
        d: isX ? 0.42 : 4.8,
        h: 2.55,
        y: BUS_BULB_HEIGHT,
        collisionOnly: true,
        district: st.district,
      });
    }
  }
  // Colliders physiques des poteaux électriques / lampadaires et feux tricolores
  for (const lamp of lamps) {
    allProps.push({
      kind: 'pole',
      x: lamp.x,
      z: lamp.z,
      w: 0.34,
      d: 0.34,
      h: 5.4,
      collisionOnly: true,
      district: lamp.district,
    });
  }
  for (const tl of trafficLights) {
    allProps.push({
      kind: 'pole',
      x: tl.x,
      z: tl.z,
      w: 0.36,
      d: 0.36,
      h: 4.8,
      collisionOnly: true,
      district: districtAt(tl.x, tl.z),
    });
  }
  for (const station of busNetwork.stations) {
    // Guichet central d'accueil en fond de gare routière (laisse les quais & baies 100 % libres)
    const kioskZ = station.z - station.roadDirZ * 3.8;
    allProps.push({
      kind: 'kiosk',
      x: station.x,
      z: kioskZ,
      w: 7.4,
      d: 3.4,
      h: 3.1,
      collisionOnly: true,
      district: station.district,
    });
  }

  // Quai de chargement marchable (h = 0.22 m <= 0.38 m) du Hub Logistique Port-Aigue
  allProps.push({
    kind: 'platform',
    x: WAREHOUSE_HUB.dockDeck.x,
    z: WAREHOUSE_HUB.dockDeck.z,
    w: WAREHOUSE_HUB.dockDeck.w,
    d: WAREHOUSE_HUB.dockDeck.d,
    h: WAREHOUSE_HUB.dockDeck.h,
    topWalkable: true,
    collisionOnly: true,
    district: 'port_aigue',
  });

  for (const c of cars) {
    chunks.get(chunkCoords(c.x, c.z).key)!.cars.push(c);
    const fp = vehicleFootprint(c.variant);
    const angled = Math.abs(Math.sin(c.rotY)) > 1e-4 && Math.abs(Math.cos(c.rotY)) > 1e-4;
    const isZAligned = Math.abs(Math.sin(c.rotY)) < 0.5;
    allProps.push({
      kind: c.variant === 'truck' ? 'truck' : c.variant === 'bus' ? 'bus' : c.variant === 'motorcycle' ? 'motorcycle' : 'car',
      x: c.x,
      z: c.z,
      w: angled ? fp.width : isZAligned ? fp.width : fp.length,
      d: angled ? fp.length : isZAligned ? fp.length : fp.width,
      h: fp.height,
      color: c.color,
      ...(angled ? { rotY: c.rotY, obb: true } : {}),
      topWalkable: true,
      collisionOnly: true,
      district: c.district,
    });
  }

  for (const tl of trafficLights) {
    chunks.get(chunkCoords(tl.x, tl.z).key)!.trafficLights.push(tl);
    allProps.push({
      kind: 'traffic_light',
      x: tl.x,
      z: tl.z,
      w: 0.48,
      d: 0.48,
      h: 5.4,
      collisionOnly: true,
      district: districtAt(tl.x, tl.z),
    });
  }

  for (const t of trees) {
    chunks.get(chunkCoords(t.x, t.z).key)!.trees.push(t);
    if (t.kind === 'fern' || t.kind === 'reed' || t.solid === false) continue;
    const ty = t.y ?? 0;
    if (t.kind === 'bush') {
      // Buisson entier solide (empêche tout passage et bloque les tirs à hauteur de corps)
      allProps.push({
        kind: 'bush',
        x: t.x,
        z: t.z,
        y: ty,
        w: 1.95 * t.scale,
        d: 1.95 * t.scale,
        h: 1.32 * t.scale,
        collisionOnly: true,
        district: t.district,
      });
    } else if (t.kind === 'pine' || t.kind === 'snow_pine') {
      // Tronc plein solide + couronne basse bloquante pour le corps tout en gardant les tirs hauts libres
      allProps.push({
        kind: 'tree',
        x: t.x,
        z: t.z,
        y: ty,
        w: 0.98 * t.scale,
        d: 0.98 * t.scale,
        h: 7.4 * t.scale,
        collisionOnly: true,
        district: t.district,
      });
      allProps.push({
        kind: 'bush',
        x: t.x,
        z: t.z,
        y: ty + 1.48 * t.scale,
        w: 1.7 * t.scale,
        d: 1.7 * t.scale,
        h: 1.35 * t.scale,
        passBullets: true,
        collisionOnly: true,
        district: t.district,
      });
    } else {
      // Arbre feuillu : souche + contreforts racinaires et tronc massif infranchissables
      allProps.push({
        kind: 'tree',
        x: t.x,
        z: t.z,
        y: ty,
        w: 1.04 * t.scale,
        d: 1.04 * t.scale,
        h: 7.4 * t.scale,
        collisionOnly: true,
        district: t.district,
      });
    }
  }

  for (const col of biome.colliders) {
    allProps.push(col);
  }
  for (const bp of biome.props) {
    chunks.get(chunkCoords(bp.x, bp.z).key)!.biomeProps.push(bp);
  }
  for (const bg of biome.grass) {
    chunks.get(chunkCoords(bg.x, bg.z).key)!.biomeGrass.push(bg);
  }

  for (const l of lamps) {
    chunks.get(chunkCoords(l.x, l.z).key)!.lamps.push(l);
    allProps.push({
      kind: 'lamp',
      x: l.x,
      z: l.z,
      w: 0.44,
      d: 0.44,
      h: 6.8,
      collisionOnly: true,
      district: l.district,
    });
  }

  // Répartition de la décoration paysagère dans les chunks correspondants
  for (const pl of landscape.planters) {
    chunks.get(chunkCoords(pl.x, pl.z).key)!.landscape.planters.push(pl);
  }
  for (const cl of landscape.climbing) {
    chunks.get(chunkCoords(cl.x, cl.z).key)!.landscape.climbing.push(cl);
  }
  for (const wk of landscape.walkways) {
    chunks.get(chunkCoords(wk.x, wk.z).key)!.landscape.walkways.push(wk);
  }
  for (const lt of landscape.lights) {
    chunks.get(chunkCoords(lt.x, lt.z).key)!.landscape.lights.push(lt);
  }
  for (const wf of landscape.waterFeatures) {
    chunks.get(chunkCoords(wf.x, wf.z).key)!.landscape.waterFeatures.push(wf);
  }
  for (const ac of landscape.accessories) {
    chunks.get(chunkCoords(ac.x, ac.z).key)!.landscape.accessories.push(ac);
  }
  for (const col of landscape.colliders) {
    allProps.push(col);
  }
  // Mobilier de quartier (haies, massifs, kiosques…) : mêmes positions que le rendu.
  for (const ch of chunks.values()) {
    for (const col of flavorColliders(planDistrictFlavor(ch), ch.district)) allProps.push(col);
  }

  // Graphe de navigation macro orthogonal (coins de trottoirs dégagés, places, devantures, quais tramway)
  const navNodes: MacroNavNode[] = [];
  const resolveClearSpot = (x: number, z: number): { x: number; z: number } => {
    if (!circleBlocked({ x, z }, 0.48, allProps, 0, 1.63)) return { x, z };
    for (const r of [0.55, 1.05, 1.65]) {
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const cx = x + Math.cos(ang) * r;
        const cz = z + Math.sin(ang) * r;
        if (!circleBlocked({ x: cx, z: cz }, 0.48, allProps, 0, 1.63)) return { x: cx, z: cz };
      }
    }
    return { x, z };
  };
  const addNode = (
    x: number,
    z: number,
    tag: MacroNavNode['tag'] = 'sidewalk',
    buildingId?: string
  ): number => {
    const spot = tag === 'tram_platform' || tag === 'bus_stop' ? { x, z } : resolveClearSpot(x, z);
    const id = navNodes.length;
    navNodes.push({ id, x: spot.x, z: spot.z, district: districtAt(spot.x, spot.z), neighbors: [], buildingId, tag });
    return id;
  };
  const connect = (a: number, b: number) => {
    if (a === b) return;
    if (!navNodes[a].neighbors.includes(b)) navNodes[a].neighbors.push(b);
    if (!navNodes[b].neighbors.includes(a)) navNodes[b].neighbors.push(a);
  };

  // Nœuds piétons aux 4 coins + milieux de trottoirs de chaque îlot (centrés dans le couloir piéton libre)
  const cornerIndex = new Map<string, number>();
  let villaPedGateNode = -1;
  let villaDriveGateNode = -1;
  for (const blk of blocks) {
    const pad = SIDEWALK_W * 0.58;
    const xL = blk.curbLeft + pad;
    const xR = blk.curbRight - pad;
    const zT = blk.curbTop + pad;
    const zB = blk.curbBottom - pad;
    const mx = (xL + xR) / 2;
    const mz = (zT + zB) / 2;
    const nw = addNode(xL, zT, 'sidewalk');
    const ne = addNode(xR, zT, 'sidewalk');
    const sw = addNode(xL, zB, 'sidewalk');
    const se = addNode(xR, zB, 'sidewalk');
    const nMid = addNode(mx, zT, 'sidewalk');
    const sMid = addNode(mx, zB, 'sidewalk');
    const wMid = addNode(xL, mz, 'sidewalk');
    const eMid = addNode(xR, mz, 'sidewalk');
    cornerIndex.set(`${blk.ix},${blk.iz},nw`, nw);
    cornerIndex.set(`${blk.ix},${blk.iz},ne`, ne);
    cornerIndex.set(`${blk.ix},${blk.iz},sw`, sw);
    cornerIndex.set(`${blk.ix},${blk.iz},se`, se);
    connect(nw, nMid);
    connect(nMid, ne);
    connect(ne, eMid);
    connect(eMid, se);
    if (blk.ix === 4 && blk.iz === 4) {
      // Sur l'îlot de la villa, on raccorde explicitement les portails piéton et voiture le long du trottoir sud.
      villaPedGateNode = addNode(PLAYER_HOUSE_LOT.walkway.x, zB, 'sidewalk');
      villaDriveGateNode = addNode(PLAYER_HOUSE_LOT.drivewayDelivery.x, zB, 'sidewalk');
      connect(sMid, villaPedGateNode);
      connect(villaPedGateNode, villaDriveGateNode);
      connect(villaDriveGateNode, se);
      connect(sMid, sw);
    } else {
      connect(se, sMid);
      connect(sMid, sw);
    }
    connect(sw, wMid);
    connect(wMid, nw);
  }

  // Liaison piétonne des passages zébrés entre îlots voisins
  for (const blk of blocks) {
    const eKey = `${blk.ix + 1},${blk.iz}`;
    if (cornerIndex.has(`${eKey},nw`)) {
      connect(cornerIndex.get(`${blk.ix},${blk.iz},ne`)!, cornerIndex.get(`${eKey},nw`)!);
      connect(cornerIndex.get(`${blk.ix},${blk.iz},se`)!, cornerIndex.get(`${eKey},sw`)!);
    }
    const sKey = `${blk.ix},${blk.iz + 1}`;
    if (cornerIndex.has(`${sKey},nw`)) {
      connect(cornerIndex.get(`${blk.ix},${blk.iz},sw`)!, cornerIndex.get(`${sKey},nw`)!);
      connect(cornerIndex.get(`${blk.ix},${blk.iz},se`)!, cornerIndex.get(`${sKey},ne`)!);
    }
  }

  // Nœuds sur les 6 places (connectés au graphe de leur îlot)
  for (const pl of CITY_PLAZAS) {
    addNode(pl.x, pl.z - Math.min(10, pl.d * 0.28), 'plaza');
    addNode(pl.x, pl.z + Math.min(10, pl.d * 0.28), 'plaza');
  }

  // Nœuds sur les quais des 20 arrêts de tramway T1 & T2 (permet aux PNJ de rejoindre et quitter les stations)
  for (const st of tramNetwork.allStops) {
    for (const pl of st.platforms) {
      addNode(pl.waitPoint.x, pl.waitPoint.z, 'tram_platform', st.id);
    }
  }

  // Nœuds sur les 18 arrêts de bus (avancées de trottoir + 2 Gares Routières)
  for (const st of busNetwork.stops) {
    for (const bulb of st.bulbs) {
      addNode(bulb.waitPoint.x, bulb.waitPoint.z, 'bus_stop', st.id);
    }
  }

  // Devantures & portes d'entrée des bâtiments visitables
  for (const b of buildings) {
    if (!b.enterable) continue;
    if (b.id === PLAYER_HOUSE_ID) {
      const porchNode = addNode(b.x, b.z + b.d / 2 + 2.4, 'building_door', b.id);
      const drivewayNode = addNode(
        PLAYER_HOUSE_LOT.drivewayDelivery.x,
        PLAYER_HOUSE_LOT.drivewayDelivery.z,
        'building_door',
        `${b.id}-driveway`
      );
      if (villaPedGateNode >= 0) connect(porchNode, villaPedGateNode);
      if (villaDriveGateNode >= 0) connect(drivewayNode, villaDriveGateNode);
      continue;
    }
    const isShopLike =
      b.archetype === 'shop' ||
      b.archetype === 'armory' ||
      b.archetype === 'fashion_shop' ||
      b.archetype === 'tech_store' ||
      b.archetype === 'bakery_cafe' ||
      b.archetype === 'restaurant' ||
      b.archetype === 'cinema';
    addNode(b.x, b.z + b.d / 2 + 2.4, isShopLike ? 'shop_front' : 'building_door', b.id);
  }

  // Rattachement de chaque devanture/place aux nœuds de trottoir visibles sans traverser de mur ou clôture
  for (let i = 0; i < navNodes.length; i++) {
    const n = navNodes[i];
    if (n.buildingId?.startsWith(PLAYER_HOUSE_ID)) continue;
    if (n.tag === 'sidewalk' && n.neighbors.length >= 2) continue;
    const candidates = navNodes
      .map((other, idx) => ({ idx, other, d: Math.hypot(other.x - n.x, other.z - n.z) }))
      .filter((item) => item.idx !== i && item.d < 95 && !item.other.buildingId?.startsWith(PLAYER_HOUSE_ID))
      .sort((a, b) => a.d - b.d);
    const clear = candidates
      .filter(
        (item) =>
          !crossesPlayerHousePerimeter(n.x, n.z, item.other.x, item.other.z) &&
          visible({ x: n.x, y: 0.92, z: n.z }, { x: item.other.x, y: 0.92, z: item.other.z }, allProps) &&
          visible({ x: n.x, y: 1.25, z: n.z }, { x: item.other.x, y: 1.25, z: item.other.z }, allProps)
      )
      .slice(0, 4);
    const toLink = clear.length > 0 ? clear : candidates.slice(0, 2);
    for (const item of toLink) connect(i, item.idx);
  }

  // Nœuds de promenade des 4 grands biomes (Forêt Est, Montagnes Ouest, Lac Nord, Bio-Zoo Sud)
  const cityNodeLimit = navNodes.length;
  for (const anchor of biome.navAnchors) {
    const id = addNode(anchor.x, anchor.z, anchor.tag);
    // Raccorde au nœud urbain ou biome le plus proche
    let bestIdx = -1;
    let bestD = Infinity;
    for (let i = 0; i < id; i++) {
      const n = navNodes[i];
      if (i >= cityNodeLimit && n.district !== navNodes[id].district) continue;
      const d = Math.hypot(n.x - anchor.x, n.z - anchor.z);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) connect(id, bestIdx);
  }

  // Points de réapparition sur la place piétonne centrale d'Owl (hors chaussée)
  const owlFt = DISTRICTS.owl.fastTravel;
  const map: MapData = {
    id: 'blackowl',
    name: 'BLACKOWL',
    subtitle: 'MÉTROPOLE & 4 BIOMES NATURELS · 1 700 × 1 700 M',
    width: BLACKOWL_SIZE,
    depth: BLACKOWL_SIZE,
    groundHeight: terrainHeightAt,
    props: allProps,
    spawns: [
      [
        { x: owlFt.x, z: owlFt.z },
        { x: owlFt.x - 8, z: owlFt.z - 2 },
        { x: owlFt.x + 8, z: owlFt.z - 2 },
        { x: owlFt.x, z: owlFt.z - 6 },
      ],
      [
        { x: DISTRICTS.braise.fastTravel.x, z: DISTRICTS.braise.fastTravel.z },
        { x: DISTRICTS.apex_chantier.fastTravel.x, z: DISTRICTS.apex_chantier.fastTravel.z },
        { x: DISTRICTS.givremur.fastTravel.x, z: DISTRICTS.givremur.fastTravel.z },
        { x: DISTRICTS.port_aigue.fastTravel.x, z: DISTRICTS.port_aigue.fastTravel.z },
      ],
    ],
    objectives: [
      { x: owlFt.x, z: owlFt.z },
      { x: DISTRICTS.foret_est.fastTravel.x, z: DISTRICTS.foret_est.fastTravel.z },
      { x: DISTRICTS.lac_nord.fastTravel.x, z: DISTRICTS.lac_nord.fastTravel.z },
    ],
  };

  const seats = buildCitySeats(allProps, buildings, recreationZones);

  cachedCity = {
    map,
    buildings,
    interactions,
    chunks,
    navNodes,
    trees,
    lamps,
    cars,
    trafficLights,
    plazas: CITY_PLAZAS,
    roundabouts,
    recreationZones,
    roads,
    sidewalks,
    crosswalks,
    landscape,
    seats,
    tramNetwork,
    busNetwork,
    logisticsNetwork,
    biome,
  };
  return cachedCity;
}
