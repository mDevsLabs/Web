import type { DistrictId, Prop, Vec2, Vec3 } from '../types.ts';
import { districtAt } from './districts.ts';
import {
  METRO_ENTRANCE_OPENING_HALF,
  type MetroCardinal,
  siteMetroEntrances,
} from './metro-entrance-siting.ts';
import type { RailSwitchSpec } from './rail-interlocking.ts';
import {
  classifyGradeSegment,
  registerGroundCutout,
  registerUndergroundFloorProvider,
  smoothElevationProfile,
  terrainHeightAt,
  waterLevelAt,
} from './terrain.ts';
import {
  projectPointOnTrack,
  sampleTrack,
  type TrackPoint,
  type TramDirection,
  type TramLineId,
  type TramTrack,
} from './tram-layout.ts';

export * from './metro-layout-tracks.ts';
import {
  M1_VERTICES,
  M2_VERTICES,
  M3_VERTICES,
  METRO_DEPOT_EXIT_MARGIN,
  METRO_DEPOT_STATION_ENDS,
  METRO_HALF_OFFSET,
  METRO_HALL_LENGTH,
  METRO_LEVEL_LOWER,
  METRO_LEVEL_UPPER,
  METRO_LINES,
  METRO_MEZZANINE_Y,
  METRO_PLATFORM_HEIGHT,
  METRO_PLATFORM_LENGTH,
  METRO_PLATFORM_WIDTH,
  METRO_PSD_DOOR_CENTERS,
  METRO_PSD_OFFSET,
  type MetroCorridorSpec,
  type MetroDepotSpec,
  type MetroEntranceSpec,
  type MetroEscalatorZone,
  type MetroLineData,
  type MetroLineId,
  type MetroNetworkData,
  type MetroPortalCutout,
  type MetroPsdWallSpec,
  type MetroStairFlightSpec,
  type MetroStationSpec,
  buildMetroTrack,
  buildStairFlightPhysics,
  getMetroTunnelFloorProvider,
  metroDepotExitThreshold,
  metroDepotMergeMainS,
} from './metro-layout-tracks.ts';

export function getMetroPortalCutouts(): readonly MetroPortalCutout[] {
  return getMetroNetwork().portalCutouts;
}

let cachedMetroNetwork: MetroNetworkData | null = null;

/** Construit et met en cache le réseau de métro 100 % souterrain complet (M1, M2, M3). */
export function getMetroNetwork(): MetroNetworkData {
  if (cachedMetroNetwork) return cachedMetroNetwork;

  const m1Out = buildMetroTrack('metro-m1-outbound', 'M1', 'outbound', M1_VERTICES, METRO_HALF_OFFSET);
  const m1In = buildMetroTrack('metro-m1-inbound', 'M1', 'inbound', [...M1_VERTICES].reverse(), METRO_HALF_OFFSET);
  const m2Out = buildMetroTrack('metro-m2-outbound', 'M2', 'outbound', M2_VERTICES, METRO_HALF_OFFSET);
  const m2In = buildMetroTrack('metro-m2-inbound', 'M2', 'inbound', [...M2_VERTICES].reverse(), METRO_HALF_OFFSET);
  const m3Out = buildMetroTrack('metro-m3-outbound', 'M3', 'outbound', M3_VERTICES, METRO_HALF_OFFSET);
  const m3In = buildMetroTrack('metro-m3-inbound', 'M3', 'inbound', [...M3_VERTICES].reverse(), METRO_HALF_OFFSET);

  interface RawStationDef {
    id: string;
    lineId: MetroLineId;
    lines: MetroLineId[];
    name: string;
    shortName: string;
    x: number;
    z: number;
    axis: 'x' | 'z';
    isHub: boolean;
    isTerminus: boolean;
    /** Directions cardinales des 2 à 4 bouches d'accès en surface (vide si la mezzanine est partagée avec la station primaire du même pôle). */
    entranceDirs: readonly ('N' | 'S' | 'E' | 'W')[];
    hasMezzanine: boolean;
  }

  const rawStations: readonly RawStationDef[] = [
    // ── LIGNE M1 (Est–Ouest, -9,5 m) ──
    { id: 'm1-cimes', lineId: 'M1', lines: ['M1'], name: 'MASSIF DES CIMES (DÉPÔT M1)', shortName: 'CIMES M1', x: -564, z: 54, axis: 'x', isHub: false, isTerminus: true, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm1-porte-braise', lineId: 'M1', lines: ['M1'], name: 'PORTE DE BRAISE', shortName: 'P. BRAISE', x: -450, z: 54, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['S', 'E'], hasMezzanine: true },
    { id: 'm1-owl-centre', lineId: 'M1', lines: ['M1', 'M2'], name: 'GRANDE GARE CENTRALE OWL', shortName: 'OWL CENTRALE', x: -44, z: 54, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['N', 'S', 'W', 'E'], hasMezzanine: true },
    { id: 'm1-apex', lineId: 'M1', lines: ['M1', 'M3'], name: 'APEX · CYBER-TOURS', shortName: 'APEX M1/M3', x: 300, z: 54, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['S', 'W', 'E'], hasMezzanine: true },
    { id: 'm1-foret', lineId: 'M1', lines: ['M1'], name: 'FORÊT D’ÉMERAUDE', shortName: 'FORÊT EST', x: 588, z: 54, axis: 'x', isHub: false, isTerminus: true, entranceDirs: ['N', 'S'], hasMezzanine: true },

    // ── LIGNE M2 (Nord–Sud, -14,5 m) ──
    { id: 'm2-lac-boreal', lineId: 'M2', lines: ['M2'], name: 'GRAND LAC BORÉAL (DÉPÔT M2)', shortName: 'LAC BORÉAL', x: -44, z: -508, axis: 'z', isHub: false, isTerminus: true, entranceDirs: ['W', 'E'], hasMezzanine: true },
    { id: 'm2-stade-nord', lineId: 'M2', lines: ['M2', 'M3'], name: 'STADE NORD · PARC BORÉAL', shortName: 'STADE NORD', x: -44, z: -294, axis: 'z', isHub: true, isTerminus: false, entranceDirs: [], hasMezzanine: false },
    { id: 'm2-owl-centre', lineId: 'M2', lines: ['M1', 'M2'], name: 'GRANDE GARE CENTRALE OWL (N.2)', shortName: 'OWL CENTRALE', x: -44, z: 54, axis: 'z', isHub: true, isTerminus: false, entranceDirs: [], hasMezzanine: false },
    { id: 'm2-parc-villa', lineId: 'M2', lines: ['M2', 'M3'], name: 'PARC SUD · LA VILLA', shortName: 'LA VILLA M2', x: -44, z: 182, axis: 'z', isHub: true, isTerminus: false, entranceDirs: [], hasMezzanine: false },
    { id: 'm2-bio-zoo', lineId: 'M2', lines: ['M2'], name: 'GRAND BIO-ZOO · PARVIS', shortName: 'BIO-ZOO M2', x: -44, z: 534, axis: 'z', isHub: false, isTerminus: true, entranceDirs: ['N', 'W'], hasMezzanine: true },

    // ── LIGNE M3 (Grande Rocade Circulaire Urbaine, -9,5 m) ──
    { id: 'm3-braise', lineId: 'M3', lines: ['M3'], name: 'BRAISE · ATELIERS VULCAIN', shortName: 'BRAISE M3', x: -300, z: 182, axis: 'z', isHub: false, isTerminus: true, entranceDirs: ['N', 'W', 'E'], hasMezzanine: true },
    { id: 'm3-sylva', lineId: 'M3', lines: ['M3'], name: 'SYLVA · CLAIRIÈRE DE LA SERRE', shortName: 'SYLVA M3', x: -300, z: -294, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm3-stade-nord', lineId: 'M3', lines: ['M2', 'M3'], name: 'STADE NORD (CORR. M2)', shortName: 'STADE M3', x: -44, z: -294, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['N', 'S', 'W', 'E'], hasMezzanine: true },
    { id: 'm3-givremur', lineId: 'M3', lines: ['M3'], name: 'GIVREMUR · ESPLANADE BORÉALE', shortName: 'GIVREMUR M3', x: 180, z: -294, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm3-apex', lineId: 'M3', lines: ['M1', 'M3'], name: 'APEX SUD (CORR. M1)', shortName: 'APEX M3', x: 300, z: 118, axis: 'z', isHub: true, isTerminus: false, entranceDirs: ['W', 'E'], hasMezzanine: true },
    { id: 'm3-port', lineId: 'M3', lines: ['M3'], name: 'PORT-AIGUE · PLACE DU PHARE', shortName: 'PORT-AIGUE M3', x: 180, z: 302, axis: 'x', isHub: false, isTerminus: false, entranceDirs: ['N', 'S'], hasMezzanine: true },
    { id: 'm3-parc-villa', lineId: 'M3', lines: ['M2', 'M3'], name: 'PARC SUD · LA VILLA (CORR. M2)', shortName: 'VILLA M3', x: -44, z: 182, axis: 'x', isHub: true, isTerminus: false, entranceDirs: ['N', 'S', 'W', 'E'], hasMezzanine: true },
  ];

  const tracksByLine: Record<MetroLineId, { out: TramTrack; inb: TramTrack }> = {
    M1: { out: m1Out, inb: m1In },
    M2: { out: m2Out, inb: m2In },
    M3: { out: m3Out, inb: m3In },
  };

  const allStations: MetroStationSpec[] = [];
  const portalCutouts: MetroPortalCutout[] = [];
  const escalators: MetroEscalatorZone[] = [];
  const psdWalls: MetroPsdWallSpec[] = [];
  const colliders: Prop[] = [];

  const MEZZ_HW = 11.6;
  const MEZZ_HD = 11.6;
  const SURFACE_STAIR_LEN = 10.2;

  for (const raw of rawStations) {
    const tr = tracksByLine[raw.lineId];
    const outProj = projectPointOnTrack(tr.out, raw.x, raw.z);
    const inProj = projectPointOnTrack(tr.inb, raw.x, raw.z);
    const outSmp = sampleTrack(tr.out, outProj.s);
    const inSmp = sampleTrack(tr.inb, inProj.s);
    const stationY = Math.round(((outSmp.y + inSmp.y) * 0.5) * 100) / 100;
    const isX = raw.axis === 'x';
    const dist = districtAt(raw.x, raw.z);
    const platCenterOff = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH * 0.5; // 5.32 m depuis l'axe des voies

    // 1. Deux quais latéraux (48 m pour M1/M3, 62 m pour M2/m3-apex) + poches extérieures d'arrivée des escaliers
    const isDeep = stationY < -11.5;
    const hallLen = isDeep ? 62.0 : METRO_HALL_LENGTH;
    const stairStartU = MEZZ_HW;
    const stairEndU = isDeep ? 27.6 : 20.6;
    const stairSteps = isDeep ? 44 : 22;
    const stairLatDist = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + 2.33; // 9,65 m (en poche extérieure hors du quai principal !)
    const stairW = 3.2;
    const nicheOuterLat = stairLatDist + stairW * 0.5 + 0.44; // 11,69 m
    const platforms: MetroStationSpec['platforms'] = (['outbound', 'inbound'] as const).map((dir) => {
      const side = dir === 'outbound' ? 1 : -1;
      const px = isX ? raw.x : raw.x + side * platCenterOff;
      const pz = isX ? raw.z + side * platCenterOff : raw.z;
      const w = isX ? hallLen : METRO_PLATFORM_WIDTH;
      const d = isX ? METRO_PLATFORM_WIDTH : hallLen;
      const faceX = isX ? 0 : -side;
      const faceZ = isX ? -side : 0;
      return {
        direction: dir,
        x: Math.round(px * 100) / 100,
        y: stationY,
        z: Math.round(pz * 100) / 100,
        w,
        d,
        waitPoint: {
          x: Math.round((px + faceX * 0.65) * 100) / 100,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: Math.round((pz + faceZ * 0.65) * 100) / 100,
        },
        faceX,
        faceZ,
      };
    });

    // Bancs de quai assisables (2 bancs par quai côté mur arrière)
    const benches: MetroStationSpec['benches'] = [];
    for (const pl of platforms) {
      const rotY = Math.atan2(pl.faceX, pl.faceZ);
      for (const off of [-10.5, -2.5]) {
        benches.push({
          x: Math.round((pl.x - pl.faceX * 1.35 + (isX ? off : 0)) * 100) / 100,
          y: pl.y + METRO_PLATFORM_HEIGHT,
          z: Math.round((pl.z - pl.faceZ * 1.35 + (isX ? 0 : off)) * 100) / 100,
          rotY,
          label: `BANC QUAI MÉTRO · ${raw.shortName}`,
        });
      }
    }

    // Colliders marchables des 2 quais + dalle pleine de fond de station
    for (const pl of platforms) {
      colliders.push({
        kind: 'sidewalk',
        x: pl.x,
        y: pl.y,
        z: pl.z,
        w: pl.w,
        d: pl.d,
        h: METRO_PLATFORM_HEIGHT,
        color: 0x7b848a,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });
    }

    const hallSpan = (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH) * 2 + 0.6; // 15,24 m
    const hallW = isX ? hallLen + 1.0 : hallSpan;
    const hallD = isX ? hallSpan : hallLen + 1.0;
    const hallH = 4.6;
    colliders.push({
      kind: 'sidewalk',
      x: raw.x,
      y: stationY - 0.5,
      z: raw.z,
      w: hallW,
      d: hallD,
      h: 0.5,
      color: 0x3b4248,
      topWalkable: true,
      collisionOnly: true,
      district: dist,
    });

    // Murs périmétriques solides de la salle de station : collés au bord externe du quai (7,50 m -> [7,32..7,68], sans toucher les escaliers [8,05..11,25])
    const longWallStartU = -hallLen * 0.5 - 0.6;
    const longWallLen = stairEndU - longWallStartU;
    const longWallMidU = (longWallStartU + stairEndU) * 0.5;
    const longWallCenterLat = METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + 0.18; // 7,50 m
    for (const side of [-1, 1] as const) {
      const wx = isX ? raw.x + longWallMidU : raw.x + side * longWallCenterLat;
      const wz = isX ? raw.z + side * longWallCenterLat : raw.z + longWallMidU;
      colliders.push({
        kind: 'wall',
        x: wx,
        y: stationY,
        z: wz,
        w: isX ? longWallLen : 0.36,
        d: isX ? 0.36 : longWallLen,
        h: hallH + 0.5,
        color: 0x4b5560,
        collisionOnly: true,
        noVault: true,
        district: dist,
      });

      // Niche extérieure de palier bas (`u ∈ [stairEndU .. +hallLen/2]`, `lat = side * (7,32 .. 11,1)`)
      const nicheLen = hallLen * 0.5 - stairEndU + 0.4;
      const nicheMidU = (stairEndU + hallLen * 0.5) * 0.5;
      const nicheLatSpan = nicheOuterLat - (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH - 0.1);
      const nicheLatCenter = side * (METRO_PSD_OFFSET + METRO_PLATFORM_WIDTH + nicheLatSpan * 0.5 - 0.1);
      colliders.push({
        kind: 'sidewalk',
        x: isX ? raw.x + nicheMidU : raw.x + nicheLatCenter,
        y: stationY,
        z: isX ? raw.z + nicheLatCenter : raw.z + nicheMidU,
        w: isX ? nicheLen : nicheLatSpan,
        d: isX ? nicheLatSpan : nicheLen,
        h: METRO_PLATFORM_HEIGHT,
        color: 0x7b848a,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });
      // Mur extérieur + fond de niche
      colliders.push({
        kind: 'wall',
        x: isX ? raw.x + nicheMidU : raw.x + side * (nicheOuterLat + 0.22),
        y: stationY + METRO_PLATFORM_HEIGHT,
        z: isX ? raw.z + side * (nicheOuterLat + 0.22) : raw.z + nicheMidU,
        w: isX ? nicheLen + 0.6 : 0.44,
        d: isX ? 0.44 : nicheLen + 0.6,
        h: hallH - METRO_PLATFORM_HEIGHT + 0.4,
        color: 0x4b5560,
        collisionOnly: true,
        noVault: true,
        district: dist,
      });
      const backLatMid = side * (hallSpan * 0.5 + (nicheOuterLat - hallSpan * 0.5) * 0.5);
      const backLatSpan = nicheOuterLat - hallSpan * 0.5 + 0.6;
      colliders.push({
        kind: 'wall',
        x: isX ? raw.x + hallLen * 0.5 + 0.2 : raw.x + backLatMid,
        y: stationY + METRO_PLATFORM_HEIGHT,
        z: isX ? raw.z + backLatMid : raw.z + hallLen * 0.5 + 0.2,
        w: isX ? 0.48 : backLatSpan,
        d: isX ? backLatSpan : 0.48,
        h: hallH - METRO_PLATFORM_HEIGHT + 0.4,
        color: 0x4b5560,
        collisionOnly: true,
        noVault: true,
        district: dist,
      });
    }
    // Murs de bout de quai (bloquent la sortie dans le vide à chaque extrémité des quais sauf accès dépôt terminus !)
    for (const endSign of [-1, 1] as const) {
      if (METRO_DEPOT_STATION_ENDS[raw.id] === endSign) continue;
      for (const pl of platforms) {
        const ex = isX ? raw.x + endSign * (hallLen * 0.5 + 0.2) : pl.x;
        const ez = isX ? pl.z : raw.z + endSign * (hallLen * 0.5 + 0.2);
        colliders.push({
          kind: 'wall',
          x: ex,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: ez,
          w: isX ? 0.48 : METRO_PLATFORM_WIDTH + 0.6,
          d: isX ? METRO_PLATFORM_WIDTH + 0.6 : 0.48,
          h: hallH - METRO_PLATFORM_HEIGHT + 0.4,
          color: 0x4b5560,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
      }
    }

    // 2. Portes palières vitrées automatiques (PSD) le long de chaque quai :
    //    - Panneaux vitrés fixes solides entre les 6 baies de portes ;
    //    - 6 colliders dynamiques de portes coulissantes (solid: true par défaut, désactivés quand la rame ouvre ses portes !)
    const stationPsds: MetroPsdWallSpec[] = [];
    for (const pl of platforms) {
      const side = pl.direction === 'outbound' ? 1 : -1;
      const psdX = isX ? raw.x : raw.x + side * METRO_PSD_OFFSET;
      const psdZ = isX ? raw.z + side * METRO_PSD_OFFSET : raw.z;
      const doorHalf = 1.05; // baie de 2,1 m de large par double porte
      const doorColliderIndices: number[] = [];

      // Segments fixes entre -hallLen/2 et +hallLen/2 autour des 6 baies
      const gaps = METRO_PSD_DOOR_CENTERS.map((c) => [c - doorHalf, c + doorHalf] as const);
      let cursor = -hallLen * 0.5;
      for (const [g0, g1] of gaps) {
        if (g0 - cursor > 0.15) {
          const segLen = g0 - cursor;
          const segMid = (cursor + g0) * 0.5;
          colliders.push({
            kind: 'window_glass',
            x: isX ? raw.x + segMid : psdX,
            y: stationY + METRO_PLATFORM_HEIGHT,
            z: isX ? psdZ : raw.z + segMid,
            w: isX ? segLen : 0.16,
            d: isX ? 0.16 : segLen,
            h: 2.35,
            color: 0x9cd4eb,
            collisionOnly: true,
            noVault: true,
            district: dist,
          });
        }
        // Baie ouvrante dynamique (index stocké pour ouverture synchronisée par `MetroSystem`)
        const doorIdx = colliders.length;
        colliders.push({
          kind: 'window_glass',
          x: isX ? raw.x + (g0 + g1) * 0.5 : psdX,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: isX ? psdZ : raw.z + (g0 + g1) * 0.5,
          w: isX ? g1 - g0 : 0.16,
          d: isX ? 0.16 : g1 - g0,
          h: 2.35,
          color: 0x9cd4eb,
          solid: true,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
        doorColliderIndices.push(doorIdx);
        cursor = g1;
      }
      if (hallLen * 0.5 - cursor > 0.15) {
        const segLen = hallLen * 0.5 - cursor;
        const segMid = (cursor + hallLen * 0.5) * 0.5;
        colliders.push({
          kind: 'window_glass',
          x: isX ? raw.x + segMid : psdX,
          y: stationY + METRO_PLATFORM_HEIGHT,
          z: isX ? psdZ : raw.z + segMid,
          w: isX ? segLen : 0.16,
          d: isX ? 0.16 : segLen,
          h: 2.35,
          color: 0x9cd4eb,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
      }

      const psdSpec: MetroPsdWallSpec = {
        stationId: raw.id,
        lineId: raw.lineId,
        direction: pl.direction,
        x: psdX,
        y: stationY + METRO_PLATFORM_HEIGHT,
        z: psdZ,
        axis: raw.axis,
        length: hallLen,
        faceX: pl.faceX,
        faceZ: pl.faceZ,
        doorCentersLocal: METRO_PSD_DOOR_CENTERS,
        doorColliderIndices,
      };
      stationPsds.push(psdSpec);
      psdWalls.push(psdSpec);
    }

    // 3. Salle Mezzanine intermédiaire (-4,2 m) + 2 à 4 bouches d'accès indépendantes en surface
    const entrances: MetroEntranceSpec[] = [];
    if (raw.hasMezzanine) {
      // Plancher solide de la mezzanine (18 m × 18 m, top = METRO_MEZZANINE_Y = -4,2 m)
      colliders.push({
        kind: 'sidewalk',
        x: raw.x,
        y: METRO_MEZZANINE_Y - 0.35,
        z: raw.z,
        w: MEZZ_HW * 2,
        d: MEZZ_HD * 2,
        h: 0.35,
        color: 0x737d85,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });

      // Détermine les côtés qui portent les descentes internes vers les quais (Est pour stations X, Sud pour stations Z ou hubs partagés M1/M3+M2)
      const hasEastPlatformStairs = isX;
      const hasSouthPlatformStairs = !isX || (raw.isHub && raw.id !== 'm1-apex');
      // Bouches implantées HORS chaussée (grille, rocade B3, tramway) : une trémie sous l'asphalte
      // provoquait transparence, chutes et collisions incohérentes. Ouvertures déjà prises réservées.
      const platformStairOpenings: (readonly [number, number])[] = [[-11.35, -7.6], [7.6, 11.35]];
      const reservedOpenings: Partial<Record<MetroCardinal, (readonly [number, number])[]>> = {};
      if (hasEastPlatformStairs) reservedOpenings.E = [...platformStairOpenings];
      if (hasSouthPlatformStairs) reservedOpenings.S = [...platformStairOpenings];
      if (raw.id === 'm1-apex') reservedOpenings.S = [...(reservedOpenings.S ?? []), [-2.7, 2.7]];
      if (raw.id === 'm3-apex') reservedOpenings.N = [...(reservedOpenings.N ?? []), [-2.7, 2.7]];
      const entranceSites = siteMetroEntrances({
        stationX: raw.x,
        stationZ: raw.z,
        mezzHalfW: MEZZ_HW,
        mezzHalfD: MEZZ_HD,
        stairLength: SURFACE_STAIR_LEN,
        stairWidths: [4.8, 3.6],
        preferred: raw.entranceDirs,
        reserved: reservedOpenings,
        axialFaces: isX ? ['E', 'W'] : ['N', 'S'],
        trackZoneHalfWidth: METRO_PSD_OFFSET,
      });
      const entranceOffsets = new Map(entranceSites.map((site) => [site.cardinal, site.offset] as const));

      // Construit les murs de mezzanine en laissant des ouvertures exactes pour chaque bouche (largeur ±2,55 autour de son décalage) et chaque descente quai (±5,47)
      const addMezzWallSide = (cardinal: 'N' | 'S' | 'E' | 'W') => {
        const isNS = cardinal === 'N' || cardinal === 'S';
        const sign = cardinal === 'S' || cardinal === 'E' ? 1 : -1;
        const halfSpan = isNS ? MEZZ_HW : MEZZ_HD;
        const wallH = 3.5;

        const openings: [number, number][] = [];
        const entOffset = entranceOffsets.get(cardinal);
        if (entOffset !== undefined) {
          openings.push([entOffset - METRO_ENTRANCE_OPENING_HALF, entOffset + METRO_ENTRANCE_OPENING_HALF]);
        }
        if ((cardinal === 'E' && hasEastPlatformStairs) || (cardinal === 'S' && hasSouthPlatformStairs)) {
          openings.push([-11.35, -7.95], [7.95, 11.35]);
        }
        // Couloir de correspondance Apex M1 ↔ M3 sur la face Sud
        if (raw.id === 'm1-apex' && cardinal === 'S') openings.push([-2.7, 2.7]);
        if (raw.id === 'm3-apex' && cardinal === 'N') openings.push([-2.7, 2.7]);

        openings.sort((a, b) => a[0] - b[0]);
        let cur = -halfSpan;
        for (const [o0, o1] of openings) {
          if (o0 - cur > 0.25) {
            const len = o0 - cur;
            const mid = (cur + o0) * 0.5;
            colliders.push({
              kind: 'wall',
              x: isNS ? raw.x + mid : raw.x + sign * (MEZZ_HW + 0.15),
              y: METRO_MEZZANINE_Y,
              z: isNS ? raw.z + sign * (MEZZ_HD + 0.15) : raw.z + mid,
              w: isNS ? len : 0.4,
              d: isNS ? 0.4 : len,
              h: wallH,
              color: 0x4b5560,
              collisionOnly: true,
              noVault: true,
              district: dist,
            });
          }
          cur = Math.max(cur, o1);
        }
        if (halfSpan - cur > 0.25) {
          const len = halfSpan - cur;
          const mid = (cur + halfSpan) * 0.5;
          colliders.push({
            kind: 'wall',
            x: isNS ? raw.x + mid : raw.x + sign * (MEZZ_HW + 0.15),
            y: METRO_MEZZANINE_Y,
            z: isNS ? raw.z + sign * (MEZZ_HD + 0.15) : raw.z + mid,
            w: isNS ? len : 0.4,
            d: isNS ? 0.4 : len,
            h: wallH,
            color: 0x4b5560,
            collisionOnly: true,
            noVault: true,
            district: dist,
          });
        }
      };
      addMezzWallSide('N');
      addMezzWallSide('S');
      addMezzWallSide('E');
      addMezzWallSide('W');

      // Construction des 2 à 4 bouches d'accès indépendantes (escalier doux 23° + double escalator vers la mezzanine)
      for (const { cardinal: card, offset: entOffset, width: entWidth } of entranceSites) {
        const dirX = card === 'W' ? 1 : card === 'E' ? -1 : 0; // pointe VERS le centre de la mezzanine (descente)
        const dirZ = card === 'N' ? 1 : card === 'S' ? -1 : 0;
        const botX = raw.x - dirX * MEZZ_HW + (card === 'N' || card === 'S' ? entOffset : 0);
        const botZ = raw.z - dirZ * MEZZ_HD + (card === 'E' || card === 'W' ? entOffset : 0);
        const topX = botX - dirX * SURFACE_STAIR_LEN;
        const topZ = botZ - dirZ * SURFACE_STAIR_LEN;
        const topY = Math.max(0, terrainHeightAt(topX, topZ));

        const flight: MetroStairFlightSpec = {
          id: `${raw.id}-ent-${card}`,
          stationId: raw.id,
          kind: 'surface_to_mezz',
          topX,
          topY,
          topZ,
          botX,
          botY: METRO_MEZZANINE_Y,
          botZ,
          dirX,
          dirZ,
          width: entWidth,
          steps: Math.max(22, Math.ceil(Math.abs(METRO_MEZZANINE_Y - topY) / 0.19)),
          hasEscalators: true,
        };
        buildStairFlightPhysics(flight, dist, colliders, escalators);

        const alongX = Math.abs(dirX) > 0.5;
        const cutMidX = (topX + botX) * 0.5;
        const cutMidZ = (topZ + botZ) * 0.5;
        const cutout: MetroPortalCutout = {
          stationId: `${raw.id}-${card}`,
          x: cutMidX,
          z: cutMidZ,
          w: alongX ? SURFACE_STAIR_LEN - 0.1 : entWidth + 0.1,
          d: alongX ? entWidth + 0.1 : SURFACE_STAIR_LEN - 0.1,
          floorY: METRO_MEZZANINE_Y,
        };
        portalCutouts.push(cutout);
        registerGroundCutout({
          id: `metro-cut-${raw.id}-${card}`,
          x: cutout.x,
          z: cutout.z,
          w: cutout.w,
          d: cutout.d,
        });

        const cardLabels: Record<'N' | 'S' | 'E' | 'W', string> = {
          N: 'ACCÈS NORD',
          S: 'ACCÈS SUD',
          E: 'ACCÈS EST',
          W: 'ACCÈS OUEST',
        };
        entrances.push({
          id: `${raw.id}-ent-${card}`,
          label: `${raw.shortName} · ${cardLabels[card]}`,
          x: topX,
          y: topY,
          z: topZ,
          cardinal: card,
          offset: entOffset,
          dirX,
          dirZ,
          flight,
          cutout,
        });
      }
    }

    // 4. Escaliers internes doux en poche extérieure (`latV = ±9,27 m`) : laissent 100 % des 4,0 m du quai libres de bout en bout !
    const internalFlights: MetroStairFlightSpec[] = [];

    for (const pl of platforms) {
      const side = pl.direction === 'outbound' ? 1 : -1;
      const latV = side * stairLatDist;
      const topX = isX ? raw.x + stairStartU : raw.x + latV;
      const topZ = isX ? raw.z + latV : raw.z + stairStartU;
      const botX = isX ? raw.x + stairEndU : raw.x + latV;
      const botZ = isX ? raw.z + latV : raw.z + stairEndU;
      const flight: MetroStairFlightSpec = {
        id: `${raw.id}-int-${pl.direction}`,
        stationId: raw.id,
        kind: 'mezz_to_platform',
        topX,
        topY: METRO_MEZZANINE_Y,
        topZ,
        botX,
        botY: stationY + METRO_PLATFORM_HEIGHT,
        botZ,
        dirX: isX ? 1 : 0,
        dirZ: isX ? 0 : 1,
        width: stairW,
        steps: stairSteps,
        hasEscalators: true,
      };
      buildStairFlightPhysics(flight, dist, colliders, escalators);
      internalFlights.push(flight);
    }

    // 5. Couloirs souterrains dédiés (correspondance Apex M1↔M3 + accès directs aux 3 dépôts conducteurs)
    const corridors: MetroCorridorSpec[] = [];
    if (raw.id === 'm1-apex') {
      corridors.push({
        id: 'corr-apex-m1-m3',
        stationId: raw.id,
        x0: 300,
        z0: 54 + MEZZ_HD - 0.5,
        x1: 300,
        z1: 118 - MEZZ_HD + 0.5,
        floorY: METRO_MEZZANINE_Y,
        width: 5.2,
        height: 3.4,
        label: 'CORRESPONDANCE M1 ↔ M3',
      });
    }
    if (raw.id === 'm1-cimes') {
      corridors.push({
        id: 'corr-depot-m1',
        stationId: raw.id,
        x0: -564 - METRO_HALL_LENGTH * 0.5,
        z0: 54 + 6.0,
        x1: -630,
        z1: 54 + 6.0,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · ATELIERS M1',
      });
    }
    if (raw.id === 'm2-lac-boreal') {
      corridors.push({
        id: 'corr-depot-m2',
        stationId: raw.id,
        x0: -44 + 6.0,
        z0: -508 - hallLen * 0.5,
        x1: -44 + 6.0,
        z1: -584,
        floorY: METRO_LEVEL_LOWER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · ATELIERS M2',
      });
    }
    if (raw.id === 'm3-braise') {
      corridors.push({
        id: 'corr-depot-m3',
        stationId: raw.id,
        x0: -300 + 6.0,
        z0: 182 + METRO_HALL_LENGTH * 0.5,
        x1: -300 + 6.0,
        z1: 260,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · ATELIERS M3',
      });
    }

    if (raw.id === 'm1-foret') {
      corridors.push({
        id: 'corr-depot-m1-foret',
        stationId: raw.id,
        x0: 588 + METRO_HALL_LENGTH * 0.5,
        z0: 54 - 7.7,
        x1: 654,
        z1: 54 - 7.7,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · TIROIR M1 FORÊT',
        openSide: 1,
      });
    }
    if (raw.id === 'm2-bio-zoo') {
      corridors.push({
        id: 'corr-depot-m2-zoo',
        stationId: raw.id,
        x0: -44 + 7.7,
        z0: 534 + hallLen * 0.5,
        x1: -44 + 7.7,
        z1: 610,
        floorY: METRO_LEVEL_LOWER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · TIROIR M2 BIO-ZOO',
      });
    }
    if (raw.id === 'm3-parc-villa') {
      corridors.push({
        id: 'corr-depot-m3-villa',
        stationId: raw.id,
        x0: -44 - METRO_HALL_LENGTH * 0.5,
        z0: 182 + 7.7,
        x1: -112,
        z1: 182 + 7.7,
        floorY: METRO_LEVEL_UPPER + METRO_PLATFORM_HEIGHT,
        width: 2.8,
        height: 3.8,
        label: 'ACCÈS CONDUCTEUR · TIROIR M3 VILLA',
      });
    }

    // Colliders sol + murs latéraux de chaque couloir piéton
    for (const cor of corridors) {
      const lenX = Math.abs(cor.x1 - cor.x0);
      const lenZ = Math.abs(cor.z1 - cor.z0);
      const cx = (cor.x0 + cor.x1) * 0.5;
      const cz = (cor.z0 + cor.z1) * 0.5;
      const alongX = lenX >= lenZ;
      const w = alongX ? lenX + 2.0 : cor.width;
      const d = alongX ? cor.width : lenZ + 2.0;
      colliders.push({
        kind: 'sidewalk',
        x: cx,
        y: cor.floorY - 0.35,
        z: cz,
        w,
        d,
        h: 0.35,
        color: 0x6f7a82,
        topWalkable: true,
        collisionOnly: true,
        district: dist,
      });
      // Mur arrière du couloir (laisse le côté voies ouvert dans le dépôt pour monter en cabine !)
      const isDepotCorr = cor.id.startsWith('corr-depot-');
      for (const side of [-1, 1] as const) {
        if (isDepotCorr && side === (cor.openSide ?? -1)) continue;
        colliders.push({
          kind: 'wall',
          x: alongX ? cx : cx + side * (cor.width * 0.5 + 0.2),
          y: cor.floorY,
          z: alongX ? cz + side * (cor.width * 0.5 + 0.2) : cz,
          w: alongX ? lenX + 1.5 : 0.4,
          d: alongX ? 0.4 : lenZ + 1.5,
          h: cor.height,
          color: 0x4b5560,
          collisionOnly: true,
          noVault: true,
          district: dist,
        });
      }
    }

    const primaryEnt = entrances[0];
    const spec: MetroStationSpec = {
      id: raw.id,
      lineId: raw.lineId,
      lines: raw.lines,
      name: raw.name,
      shortName: raw.shortName,
      district: dist,
      isHub: raw.isHub,
      isElevated: false,
      isTerminus: raw.isTerminus,
      x: raw.x,
      y: stationY,
      z: raw.z,
      axis: raw.axis,
      portalX: primaryEnt ? primaryEnt.x : raw.x,
      portalY: primaryEnt ? primaryEnt.y : 0,
      portalZ: primaryEnt ? primaryEnt.z : raw.z,
      portalYaw: primaryEnt ? Math.atan2(primaryEnt.dirX, primaryEnt.dirZ) : 0,
      entrances,
      hasMezzanine: raw.hasMezzanine,
      mezzanineY: METRO_MEZZANINE_Y,
      mezzanineHalfW: MEZZ_HW,
      mezzanineHalfD: MEZZ_HD,
      internalFlights,
      corridors,
      psdWalls: stationPsds,
      outboundS: outProj.s,
      inboundS: inProj.s,
      platforms,
      benches,
    };
    allStations.push(spec);
  }

  // Enregistrement du plancher souterrain multi-niveaux (surface → mezzanine → quai M1/M3 → quai M2 → dépôts)
  registerUndergroundFloorProvider((x, z, feetY) => {
    // 1. Dans une trémie d'escalier ouverte (strictement à l'intérieur des marches) : le sol de surface est percé !
    for (const c of portalCutouts) {
      if (Math.abs(x - c.x) <= c.w * 0.5 - 0.12 && Math.abs(z - c.z) <= c.d * 0.5 - 0.12) {
        return c.floorY - 0.4;
      }
    }
    // 2. Sous terre (`feetY < -0.35`) : renvoie le plancher porteur immédiatement sous le joueur (mezzanine, quai M1/M3, quai M2 ou dépôt)
    if (feetY !== undefined && feetY < -0.35) {
      let bestBelow = -Infinity;
      let lowestMatched = Infinity;
      const offer = (fy: number) => {
        if (fy < lowestMatched) lowestMatched = fy;
        if (fy <= feetY + 0.55 && fy > bestBelow) bestBelow = fy;
      };

      for (const st of allStations) {
        const isX = st.axis === 'x';
        const stHallLen = st.y < -11.5 ? 62 : METRO_HALL_LENGTH;
        const hw = (isX ? stHallLen + 18 : 28) * 0.5;
        const hd = (isX ? 28 : stHallLen + 18) * 0.5;
        if (Math.abs(x - st.x) <= hw && Math.abs(z - st.z) <= hd) {
          offer(st.y);
          if (st.hasMezzanine && Math.abs(x - st.x) <= st.mezzanineHalfW + 1.5 && Math.abs(z - st.z) <= st.mezzanineHalfD + 1.5) {
            offer(st.mezzanineY);
          }
        }
        for (const cor of st.corridors) {
          const minX = Math.min(cor.x0, cor.x1) - cor.width;
          const maxX = Math.max(cor.x0, cor.x1) + cor.width;
          const minZ = Math.min(cor.z0, cor.z1) - cor.width;
          const maxZ = Math.max(cor.z0, cor.z1) + cor.width;
          if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
            offer(cor.floorY);
          }
        }
      }
      for (const dp of [...m1Depots, ...m2Depots, ...m3Depots]) {
        if (Math.abs(x - dp.x) <= dp.w * 0.5 + 2 && Math.abs(z - dp.z) <= dp.d * 0.5 + 2) {
          offer(dp.y);
        }
      }
      if (bestBelow > -Infinity) return bestBelow;
      if (lowestMatched < Infinity) return lowestMatched;
      // Hors station/dépôt : radier exact du tunnel (M1/M3 à -9,5 m, M2 à -14,5 m).
      // L'ancien retour -15,0 m faisait chuter le joueur de 5,5 m dans les tunnels M1/M3.
      const tunnel = getMetroTunnelFloorProvider()?.(x, z, feetY);
      if (tunnel !== null && tunnel !== undefined) return tunnel;
      // Le fournisseur est branché : hors emprise connue, on laisse le sol de surface
      // décider (le joueur ne doit pas rester suspendu dans un vide arbitraire).
      if (getMetroTunnelFloorProvider()) return null;
      return METRO_LEVEL_LOWER - 0.5;
    }
    return null;
  });

  // ── 3 GARES-DÉPÔTS 100 % SOUTERRAINS (M1 Cimes -9,5 m, M2 Lac Boréal -14,5 m, M3 Braise -9,5 m) ──
  const buildDepotTrack = (
    id: string,
    lineId: MetroLineId,
    dir: TramDirection,
    x0: number,
    z0: number,
    y0: number,
    x1: number,
    z1: number,
    main: TramTrack
  ): TramTrack => {
    const mainProj = projectPointOnTrack(main, x1, z1);
    const mainSmp = sampleTrack(main, mainProj.s);
    const axisZ = Math.abs(z1 - z0) >= Math.abs(x1 - x0);
    const midPt = axisZ
      ? { x: x0, z: (z0 + z1) * 0.5, y: (y0 + mainSmp.y) * 0.5 }
      : { x: (x0 + x1) * 0.5, z: z0, y: (y0 + mainSmp.y) * 0.5 };
    return buildMetroTrack(
      id,
      lineId,
      dir,
      [
        { x: x0, z: z0, y: y0, locked: true },
        midPt,
        { x: x1, z: z1, y: mainSmp.y, locked: true },
      ],
      0,
      true,
      { lineId: lineId as unknown as TramLineId, direction: dir, mainS: mainProj.s }
    );
  };

  const m1DepA = buildDepotTrack('metro-dep-m1-1', 'M1', 'outbound', -630, 51.0, METRO_LEVEL_UPPER, -592, 54 + METRO_HALF_OFFSET, m1Out);
  const m1DepB = buildDepotTrack('metro-dep-m1-2', 'M1', 'outbound', -630, 57.0, METRO_LEVEL_UPPER, -592, 54 + METRO_HALF_OFFSET, m1Out);
  const m2DepA = buildDepotTrack('metro-dep-m2-1', 'M2', 'outbound', -47.0, -584, METRO_LEVEL_LOWER, -44 - METRO_HALF_OFFSET, -542, m2Out);
  const m2DepB = buildDepotTrack('metro-dep-m2-2', 'M2', 'outbound', -41.0, -584, METRO_LEVEL_LOWER, -44 - METRO_HALF_OFFSET, -542, m2Out);
  const m3DepA = buildDepotTrack('metro-dep-m3-1', 'M3', 'outbound', -303.0, 260, METRO_LEVEL_UPPER, -300 + METRO_HALF_OFFSET, 210, m3Out);
  const m3DepB = buildDepotTrack('metro-dep-m3-2', 'M3', 'outbound', -297.0, 260, METRO_LEVEL_UPPER, -300 + METRO_HALF_OFFSET, 210, m3Out);

  const m1Depots: MetroDepotSpec[] = [
    {
      id: 'depot-metro-m1',
      lineId: 'M1',
      name: 'ATELIERS SOUTERRAINS M1 · CIMES',
      district: 'montagnes_ouest',
      x: -608,
      y: METRO_LEVEL_UPPER,
      z: 54,
      w: 58,
      d: 16,
      exitDirection: 'outbound',
      sidings: [
        { id: 'metro-dep-m1-1', label: 'VOIE M1-A · RAME M1-101', track: m1DepA, parkS: 16, bufferX: -631, bufferY: METRO_LEVEL_UPPER, bufferZ: 51.0 },
        { id: 'metro-dep-m1-2', label: 'VOIE M1-B · RAME M1-102', track: m1DepB, parkS: 16, bufferX: -631, bufferY: METRO_LEVEL_UPPER, bufferZ: 57.0 },
      ],
    },
  ];
  const m2Depots: MetroDepotSpec[] = [
    {
      id: 'depot-metro-m2',
      lineId: 'M2',
      name: 'ATELIERS SOUTERRAINS M2 · LAC BORÉAL',
      district: 'lac_nord',
      x: -44,
      y: METRO_LEVEL_LOWER,
      z: -562,
      w: 16,
      d: 58,
      exitDirection: 'outbound',
      sidings: [
        { id: 'metro-dep-m2-1', label: 'VOIE M2-A · RAME M2-101', track: m2DepA, parkS: 16, bufferX: -47.0, bufferY: METRO_LEVEL_LOWER, bufferZ: -585 },
        { id: 'metro-dep-m2-2', label: 'VOIE M2-B · RAME M2-102', track: m2DepB, parkS: 16, bufferX: -41.0, bufferY: METRO_LEVEL_LOWER, bufferZ: -585 },
      ],
    },
  ];
  const m3Depots: MetroDepotSpec[] = [
    {
      id: 'depot-metro-m3',
      lineId: 'M3',
      name: 'ATELIERS SOUTERRAINS M3 · BRAISE',
      district: 'braise',
      x: -300,
      y: METRO_LEVEL_UPPER,
      z: 236,
      w: 18,
      d: 58,
      exitDirection: 'outbound',
      sidings: [
        { id: 'metro-dep-m3-1', label: 'VOIE M3-A · RAME M3-101', track: m3DepA, parkS: 16, bufferX: -303.0, bufferY: METRO_LEVEL_UPPER, bufferZ: 261 },
        { id: 'metro-dep-m3-2', label: 'VOIE M3-B · RAME M3-102', track: m3DepB, parkS: 16, bufferX: -297.0, bufferY: METRO_LEVEL_UPPER, bufferZ: 261 },
      ],
    },
  ];

  // Tiroirs-garages des terminus opposés (Forêt M1, Bio-Zoo M2, Villa M3) : une rame pilotable
  // garée à CHAQUE terminus. Ils englobent l'arrière-gare, ce qui supprime aussi le mur sombre
  // de fond de tunnel visible depuis les quais. Sortie vers la voie RETOUR (`inbound`).
  const m1DepForet = buildDepotTrack('metro-dep-m1-3', 'M1', 'inbound', 654, 54 - 4.7, METRO_LEVEL_UPPER, 616, 54 - METRO_HALF_OFFSET, m1In);
  const m2DepZoo = buildDepotTrack('metro-dep-m2-3', 'M2', 'inbound', -44 + 4.7, 610, METRO_LEVEL_LOWER, -44 + METRO_HALF_OFFSET, 568, m2In);
  const m3DepVilla = buildDepotTrack('metro-dep-m3-3', 'M3', 'inbound', -112, 182 + 4.7, METRO_LEVEL_UPPER, -72, 182 + METRO_HALF_OFFSET, m3In);
  m1Depots.push({
    id: 'depot-metro-m1-foret',
    lineId: 'M1',
    name: 'TIROIR-GARAGE M1 · FORÊT D’ÉMERAUDE',
    district: districtAt(632, 54),
    x: 632,
    y: METRO_LEVEL_UPPER,
    z: 54,
    w: 58,
    d: 16,
    exitDirection: 'inbound',
    sidings: [
      { id: 'metro-dep-m1-3', label: 'VOIE M1-C · RAME M1-103', track: m1DepForet, parkS: 16, bufferX: 655, bufferY: METRO_LEVEL_UPPER, bufferZ: 54 - 4.7 },
    ],
  });
  m2Depots.push({
    id: 'depot-metro-m2-zoo',
    lineId: 'M2',
    name: 'TIROIR-GARAGE M2 · GRAND BIO-ZOO',
    district: districtAt(-44, 588),
    x: -44,
    y: METRO_LEVEL_LOWER,
    z: 588,
    w: 16,
    d: 58,
    exitDirection: 'inbound',
    sidings: [
      { id: 'metro-dep-m2-3', label: 'VOIE M2-C · RAME M2-103', track: m2DepZoo, parkS: 16, bufferX: -44 + 4.7, bufferY: METRO_LEVEL_LOWER, bufferZ: 611 },
    ],
  });
  m3Depots.push({
    id: 'depot-metro-m3-villa',
    lineId: 'M3',
    name: 'TIROIR-GARAGE M3 · PARC SUD LA VILLA',
    district: districtAt(-90, 182),
    x: -90,
    y: METRO_LEVEL_UPPER,
    z: 182,
    w: 58,
    d: 16,
    exitDirection: 'inbound',
    sidings: [
      { id: 'metro-dep-m3-3', label: 'VOIE M3-C · RAME M3-103', track: m3DepVilla, parkS: 16, bufferX: -113, bufferY: METRO_LEVEL_UPPER, bufferZ: 182 + 4.7 },
    ],
  });

  // Dalles solides sous les dépôts souterrains
  for (const dp of [...m1Depots, ...m2Depots, ...m3Depots]) {
    colliders.push({
      kind: 'sidewalk',
      x: dp.x,
      y: dp.y - 0.5,
      z: dp.z,
      w: dp.w + 4,
      d: dp.d + 4,
      h: 0.5,
      color: 0x3b4248,
      topWalkable: true,
      collisionOnly: true,
      district: dp.district,
    });
  }

  // ── 4 AIGUILLAGES INTELLIGENTS MÉTRO (M3 ↔ M1 & M3 ↔ M2) ──
  const switches: RailSwitchSpec[] = [
    {
      id: 'msw-apex-conv',
      label: 'AIG. APEX · FUSION M3 → M1',
      network: 'metro',
      kind: 'converging',
      x: 274,
      y: METRO_LEVEL_UPPER,
      z: 54 + METRO_HALF_OFFSET,
      yaw: Math.PI / 2,
      divergeSign: 1,
      primaryBranch: { lineId: 'M1', direction: 'outbound', s: projectPointOnTrack(m1Out, 274, 54 + METRO_HALF_OFFSET).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, 300, 32).s },
      sharedSectionId: 'metro-apex-junction',
      conflictGroup: 'metro-apex-group',
      holdDistance: 18,
    },
    {
      id: 'msw-apex-div',
      label: 'AIG. APEX · BIFURCATION M1 ↔ M3',
      network: 'metro',
      kind: 'diverging',
      x: 326,
      y: METRO_LEVEL_UPPER,
      z: 54 + METRO_HALF_OFFSET,
      yaw: Math.PI / 2,
      divergeSign: -1,
      primaryBranch: { lineId: 'M1', direction: 'outbound', s: projectPointOnTrack(m1Out, 326, 54 + METRO_HALF_OFFSET).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, 300, 82).s },
      conflictGroup: 'metro-apex-group',
      holdDistance: 18,
    },
    {
      id: 'msw-stade-conv',
      label: 'AIG. STADE · FUSION M3 → M2',
      network: 'metro',
      kind: 'converging',
      x: -44 + METRO_HALF_OFFSET,
      y: METRO_LEVEL_LOWER,
      z: -318,
      yaw: 0,
      divergeSign: 1,
      primaryBranch: { lineId: 'M2', direction: 'outbound', s: projectPointOnTrack(m2Out, -44 + METRO_HALF_OFFSET, -318).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, -68, -294).s },
      sharedSectionId: 'metro-stade-junction',
      conflictGroup: 'metro-stade-group',
      holdDistance: 18,
    },
    {
      id: 'msw-stade-div',
      label: 'AIG. STADE · BIFURCATION M2 ↔ M3',
      network: 'metro',
      kind: 'diverging',
      x: -44 + METRO_HALF_OFFSET,
      y: METRO_LEVEL_LOWER,
      z: -268,
      yaw: 0,
      divergeSign: -1,
      primaryBranch: { lineId: 'M2', direction: 'outbound', s: projectPointOnTrack(m2Out, -44 + METRO_HALF_OFFSET, -268).s },
      secondaryBranch: { lineId: 'M3', direction: 'outbound', s: projectPointOnTrack(m3Out, -18, -294).s },
      conflictGroup: 'metro-stade-group',
      holdDistance: 18,
    },
  ];

  const toMapPoly = (tr: TramTrack): { x: number; z: number; elevated: boolean }[] => {
    const out: { x: number; z: number; elevated: boolean }[] = [];
    for (let i = 0; i < tr.points.length; i += 3) {
      const p = tr.points[i];
      out.push({ x: p.x, z: p.z, elevated: false });
    }
    const last = tr.points[tr.points.length - 1];
    out.push({ x: last.x, z: last.z, elevated: false });
    return out;
  };

  const lines: Record<MetroLineId, MetroLineData> = {
    M1: {
      id: 'M1',
      meta: METRO_LINES.M1,
      outbound: m1Out,
      inbound: m1In,
      stations: allStations.filter((s) => s.lineId === 'M1'),
      depots: m1Depots,
      mapPolyline: toMapPoly(m1Out),
    },
    M2: {
      id: 'M2',
      meta: METRO_LINES.M2,
      outbound: m2Out,
      inbound: m2In,
      stations: allStations.filter((s) => s.lineId === 'M2'),
      depots: m2Depots,
      mapPolyline: toMapPoly(m2Out),
    },
    M3: {
      id: 'M3',
      meta: METRO_LINES.M3,
      outbound: m3Out,
      inbound: m3In,
      stations: allStations.filter((s) => s.lineId === 'M3'),
      depots: m3Depots,
      mapPolyline: toMapPoly(m3Out),
    },
  };

  cachedMetroNetwork = {
    lines,
    allStations,
    allDepots: [...m1Depots, ...m2Depots, ...m3Depots],
    switches,
    portalCutouts,
    escalators,
    psdWalls,
    colliders,
  };
  return cachedMetroNetwork;
}
