import { clamp, seeded } from '../math.ts';
import type { DistrictId, Prop, Vec2, Vec3 } from '../types.ts';
import type { BuildingSpec } from './buildings-data.ts';
import { getBusNetwork } from './bus-layout.ts';
import type { TreeKind, TreePlacement } from './city-layout.ts';
import { CITY_HALF, districtAt } from './districts.ts';
import { getMetroNetwork } from './metro-layout.ts';
import {
  ALPINE_POND_CENTER,
  FOREST_STREAM_WATER_Y,
  forestStreamCenterX,
  LAKE_ISLANDS,
  LAKE_WATER_Y,
  MOUNTAIN_SUMMIT_POS,
  OBSERVATION_TOWER_POS,
  SLED_TRACKS,
  terrainHeightAt,
  terrainNormalAt,
  terrainSurfaceAt,
  TRANSIT_TERRAIN_PADS,
  waterLevelAt,
  ZOO_WATER_POOLS,
} from './terrain.ts';
import { getTramNetwork } from './tram-layout.ts';

import { type BiomeNavAnchor, type BiomePropSpec, CHAIRLIFT_END, CHAIRLIFT_START, type ChairliftPylonSpec, type GrassTuftPlacement, isInsideTransitClearance, type PierSpec, pushBox, type ZooPlaqueSpec, type ZooTrainStation } from "./biome-layout-types.ts";

export function buildPerimeterBuildings(): BuildingSpec[] {
  const towH = terrainHeightAt(OBSERVATION_TOWER_POS.x, OBSERVATION_TOWER_POS.z);
  const forestStationY = terrainHeightAt(556, 26);
  const forestBuvetteY = terrainHeightAt(612, -226);
  const baseChaletY = terrainHeightAt(-534, 24);
  const westSecoursY = terrainHeightAt(-546, -184);
  const lakeBoathouseY = terrainHeightAt(26, -514);
  return [
    // ── EST : FORÊT ──
    {
      id: 'foret-garde-pavillon',
      name: 'PAVILLON DES GARDES FORESTIERS',
      archetype: 'ranger_station',
      district: 'foret_est',
      x: 556,
      z: 26,
      w: 18,
      d: 14,
      floors: 1,
      enterable: true,
      color: 0x735338,
      accent: 0x68c468,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x3b4d37,
      baseY: Number(forestStationY.toFixed(2)),
    },
    {
      id: 'foret-belvedere-tour',
      name: 'BELVÉDÈRE DE LA CANOPÉE',
      archetype: 'observation_tower',
      district: 'foret_est',
      x: OBSERVATION_TOWER_POS.x,
      z: OBSERVATION_TOWER_POS.z,
      w: 12,
      d: 12,
      floors: 3,
      enterable: true,
      color: 0x7e5a3b,
      accent: 0xa6e067,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x45583d,
      baseY: Number(towH.toFixed(2)),
    },
    {
      id: 'foret-buvette-clairiere',
      name: 'BUVETTE DE LA CLAIRIÈRE',
      archetype: 'bakery_cafe',
      district: 'foret_est',
      x: 612,
      z: -226,
      w: 14,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0x876240,
      accent: 0xffd07a,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x5c3e2b,
      baseY: Number(forestBuvetteY.toFixed(2)),
    },

    // ── OUEST : MONTAGNES ──
    {
      id: 'mont-chalet-station',
      name: 'CHALET DU TÉLÉSIÈGE',
      archetype: 'mountain_chalet',
      district: 'montagnes_ouest',
      x: -534,
      z: 24,
      w: 18,
      d: 14,
      floors: 2,
      enterable: true,
      color: 0x7c5335,
      accent: 0xffa44f,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0xdfe9ef,
      baseY: Number(baseChaletY.toFixed(2)),
    },
    {
      id: 'mont-refuge-sommet',
      name: 'REFUGE DES GLACIERS · 44 M',
      archetype: 'mountain_chalet',
      district: 'montagnes_ouest',
      x: MOUNTAIN_SUMMIT_POS.x,
      z: MOUNTAIN_SUMMIT_POS.z,
      w: 18,
      d: 14,
      floors: 2,
      enterable: true,
      color: 0x6f4a30,
      accent: 0xffb361,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0xeaf4fa,
      baseY: MOUNTAIN_SUMMIT_POS.y,
    },
    {
      id: 'mont-secours-alpin',
      name: 'POSTE SECOURS ALPIN',
      archetype: 'ranger_station',
      district: 'montagnes_ouest',
      x: -546,
      z: -184,
      w: 14,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0x994134,
      accent: 0xff7057,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0xdce8ef,
      baseY: Number(westSecoursY.toFixed(2)),
    },

    // ── NORD : LAC BORÉAL ──
    {
      id: 'lac-capitainerie',
      name: 'CAPITAINERIE & NAUTIQUE',
      archetype: 'lake_boathouse',
      district: 'lac_nord',
      x: 26,
      z: -514,
      w: 18,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0x4b6e7d,
      accent: 0x67dcff,
      facadeStyle: 'wood',
      shape: 'gable_roof',
      roofColor: 0x2c4857,
      baseY: Number(lakeBoathouseY.toFixed(2)),
    },

    // ── SUD : BIO-ZOO ──
    {
      id: 'zoo-pavillon-accueil',
      name: 'CENTRE BIO-ZOO & NURSERIE',
      archetype: 'zoo_pavilion',
      district: 'zoo_sud',
      x: 34,
      z: 538,
      w: 18,
      d: 14,
      floors: 2,
      enterable: true,
      color: 0xd9c7a3,
      accent: 0x6ce39a,
      facadeStyle: 'plaster',
      shape: 'gable_roof',
      roofColor: 0x4e7048,
      baseY: 0,
    },
    {
      id: 'zoo-bistro-savane',
      name: 'BISTRO DE LA SAVANE',
      archetype: 'bakery_cafe',
      district: 'zoo_sud',
      x: -36,
      z: 538,
      w: 16,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0xcba875,
      accent: 0xffc663,
      facadeStyle: 'wood',
      awningColor: 0xd67c35,
      baseY: 0,
    },
    {
      id: 'zoo-clinique-vet',
      name: 'CLINIQUE VÉTÉRINAIRE DU ZOO',
      archetype: 'clinic',
      district: 'zoo_sud',
      x: -220,
      z: 538,
      w: 16,
      d: 12,
      floors: 1,
      enterable: true,
      color: 0xe3e8e4,
      accent: 0x57dbab,
      facadeStyle: 'plaster',
      baseY: 0,
    },
  ];
}

export function buildForestFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  grass: GrassTuftPlacement[],
  navAnchors: BiomeNavAnchor[]
): void {
  const rand = seeded(4801);
  // 1. Trois ponts en bois enjambant le Ruisseau d'Émeraude sur les allées principales
  for (const bridgeZ of [-210, 0, 210]) {
    const cx = forestStreamCenterX(bridgeZ);
    const bankY = Math.max(terrainHeightAt(cx - 10, bridgeZ), terrainHeightAt(cx + 10, bridgeZ), FOREST_STREAM_WATER_Y + 0.72);
    props.push({
      kind: 'wood_bridge',
      x: cx,
      y: bankY,
      z: bridgeZ,
      w: 18.5,
      h: 0.45,
      d: 7.4,
      rotY: 0,
      district: 'foret_est',
      label: bridgeZ === 0 ? 'PONT DE L’ÉMERAUDE' : 'PASSERELLE FORESTIÈRE',
    });
    // Tablier praticable + rampes douces aux extrémités
    pushBox(colliders, 'bridge', cx, bankY - 0.16, bridgeZ, 18.2, 0.24, 7.2, 'foret_est', { topWalkable: true });
    pushBox(colliders, 'wood', cx - 10.2, bankY - 0.34, bridgeZ, 2.4, 0.22, 7.2, 'foret_est', { topWalkable: true });
    pushBox(colliders, 'wood', cx + 10.2, bankY - 0.34, bridgeZ, 2.4, 0.22, 7.2, 'foret_est', { topWalkable: true });
    // Garde-corps bois latéraux
    pushBox(colliders, 'railing', cx, bankY + 0.08, bridgeZ - 3.45, 18.2, 0.96, 0.22, 'foret_est', { noVault: true });
    pushBox(colliders, 'railing', cx, bankY + 0.08, bridgeZ + 3.45, 18.2, 0.96, 0.22, 'foret_est', { noVault: true });
    // Lanternes aux angles du pont
    for (const sx of [-8.6, 8.6]) {
      for (const sz of [-3.3, 3.3]) {
        props.push({
          kind: 'lantern_post',
          x: cx + sx,
          y: bankY,
          z: bridgeZ + sz,
          w: 0.4,
          h: 2.8,
          d: 0.4,
          rotY: 0,
          district: 'foret_est',
        });
      }
    }
    navAnchors.push({ x: cx - 13, z: bridgeZ, tag: 'sidewalk' }, { x: cx + 13, z: bridgeZ, tag: 'sidewalk' });
  }

  // 2. Mobilier forestier le long des sentiers et clairières
  const picnicSpots: [number, number][] = [
    [544, 6],
    [588, -14],
    [604, -206],
    [664, 152],
    [712, -118],
    [742, 66],
  ];
  for (const [px, pz] of picnicSpots) {
    if (isInsideTransitClearance(px, pz)) continue;
    const py = terrainHeightAt(px, pz);
    props.push({
      kind: 'picnic_table',
      x: px,
      y: py,
      z: pz,
      w: 2.2,
      h: 0.8,
      d: 1.8,
      rotY: (rand() - 0.5) * 0.8,
      district: 'foret_est',
    });
    pushBox(colliders, 'wood', px, py, pz, 2.0, 0.8, 1.5, 'foret_est');
  }

  for (let i = 0; i < 24; i++) {
    const zPos = -410 + i * 36;
    const xPos = i % 2 === 0 ? 526 : 692;
    if (Math.abs(xPos - forestStreamCenterX(zPos)) < 16) continue;
    if (isInsideTransitClearance(xPos, zPos)) continue;
    const py = terrainHeightAt(xPos, zPos);
    props.push({
      kind: 'park_bench',
      x: xPos,
      y: py,
      z: zPos,
      w: 2.0,
      h: 0.9,
      d: 0.7,
      rotY: i % 2 === 0 ? Math.PI / 2 : 0,
      district: 'foret_est',
    });
    pushBox(colliders, 'bench', xPos, py, zPos, 1.8, 0.85, 0.7, 'foret_est');
  }

  for (const [sx, sz] of [[522, 8], [522, -202], [522, 202], [734, 42]]) {
    if (isInsideTransitClearance(sx, sz)) continue;
    props.push({
      kind: 'trail_sign',
      x: sx,
      y: terrainHeightAt(sx, sz),
      z: sz,
      w: 0.8,
      h: 2.3,
      d: 0.4,
      rotY: -0.35,
      district: 'foret_est',
    });
  }

  // Rochers granitiques & rondins moussus
  for (let i = 0; i < 72; i++) {
    const rx = 532 + rand() * 305;
    const rz = -468 + rand() * 936;
    if (Math.abs(rx - forestStreamCenterX(rz)) < 9) continue;
    if (Math.abs(rz) < 9 || Math.abs(rz - 210) < 8 || Math.abs(rz + 210) < 8) continue;
    if (buildings.some((b) => Math.abs(rx - b.x) < b.w && Math.abs(rz - b.z) < b.d)) continue;
    if (isInsideTransitClearance(rx, rz)) continue;
    const ry = terrainHeightAt(rx, rz);
    const isLog = i % 3 === 0;
    const size = 1.2 + rand() * 2.1;
    props.push({
      kind: isLog ? 'log_pile' : 'boulder',
      x: rx,
      y: ry,
      z: rz,
      w: size,
      h: isLog ? 0.68 : size * 0.65,
      d: isLog ? 3.2 : size,
      rotY: rand() * Math.PI * 2,
      district: 'foret_est',
    });
    if (size > 1.85) {
      pushBox(colliders, 'rock', rx, ry, rz, size * 0.85, size * 0.6, size * 0.85, 'foret_est');
    }
  }

  // 3. Plantation dense & stratifiée (Chênes, Hêtres, Bouleaux, Érables automnaux, Épicéas géants, Saules, Buissons à baies/fleuris, Souches moussues)
  const speciesPool: TreeKind[] = [
    'oak',
    'beech',
    'birch',
    'pine',
    'maple',
    'giant_spruce',
    'oak',
    'beech',
    'maple',
    'cypress',
    'giant_spruce',
  ];
  let placed = 0;
  let attempts = 0;
  while (placed < 1650 && attempts < 4800) {
    attempts++;
    const x = 514 + rand() * 326;
    const z = -478 + rand() * 956;
    if (x < CITY_HALF + 8) continue;
    // Garder les sentiers balisés, le lit du ruisseau et les clairières dégagés
    const dStream = Math.abs(x - forestStreamCenterX(z));
    if (dStream < 7.5) continue;
    if (Math.abs(z) < 6.4 && x < 775) continue;
    if ((Math.abs(z - 210) < 5.6 || Math.abs(z + 210) < 5.6) && x < 790) continue;
    if (Math.abs(Math.hypot(x - 665, z) - 165) < 5.2) continue;
    if (buildings.some((b) => Math.abs(x - b.x) < b.w * 0.72 + 4 && Math.abs(z - b.z) < b.d * 0.72 + 4)) continue;
    if (isInsideTransitClearance(x, z)) continue;

    const surf = terrainSurfaceAt(x, z);
    const y = terrainHeightAt(x, z);
    let kind: TreeKind;
    const rKind = rand();
    if (dStream < 13.5) {
      kind = rKind < 0.36 ? 'reed' : rKind < 0.68 ? 'willow' : rKind < 0.85 ? 'fern' : 'flowering_bush';
    } else if (rKind < 0.18) {
      kind = 'fern';
    } else if (rKind < 0.28) {
      kind = 'berry_bush';
    } else if (rKind < 0.37) {
      kind = 'flowering_bush';
    } else if (rKind < 0.43) {
      kind = 'bush';
    } else if (rKind < 0.48) {
      kind = 'mossy_stump';
    } else {
      kind = speciesPool[Math.floor(rand() * speciesPool.length)];
    }
    if (surf === 'gravel_path') continue;
    const scale =
      kind === 'fern' || kind === 'reed' || kind === 'mossy_stump'
        ? 0.85 + rand() * 0.55
        : kind === 'berry_bush' || kind === 'flowering_bush'
          ? 0.85 + rand() * 0.48
          : kind === 'giant_spruce'
            ? 0.95 + rand() * 0.45
            : kind === 'oak' || kind === 'maple'
              ? 0.92 + rand() * 0.52
              : 0.85 + rand() * 0.48;
    const isNonBlockingPlant =
      kind === 'fern' || kind === 'reed' || kind === 'berry_bush' || kind === 'flowering_bush' || kind === 'mossy_stump';
    trees.push({
      x,
      y,
      z,
      scale,
      rotY: rand() * Math.PI * 2,
      district: 'foret_est',
      kind,
      solid: !isNonBlockingPlant,
    });
    placed++;
  }

  // 4. Tapis d'herbes hautes & fleurs des bois (instancié GPU)
  for (let i = 0; i < 3000; i++) {
    const gx = 510 + rand() * 332;
    const gz = -480 + rand() * 960;
    if (Math.abs(gx - forestStreamCenterX(gz)) < 6.8) continue;
    if (terrainSurfaceAt(gx, gz) === 'gravel_path') continue;
    if (buildings.some((b) => Math.abs(gx - b.x) < b.w * 0.58 && Math.abs(gz - b.z) < b.d * 0.58)) continue;
    grass.push({
      x: gx,
      y: terrainHeightAt(gx, gz),
      z: gz,
      scale: 0.75 + rand() * 0.7,
      rotY: rand() * Math.PI * 2,
    });
  }

  navAnchors.push(
    { x: 540, z: 0, tag: 'sidewalk' },
    { x: 590, z: 0, tag: 'sidewalk' },
    // Berge Est, au-delà de la rampe du pont de l'Émeraude (x = 675 tombait sur son tablier).
    { x: Math.round(forestStreamCenterX(0)) + 26, z: 0, tag: 'sidewalk' },
    { x: 745, z: 32, tag: 'building_door' },
    { x: 612, z: -210, tag: 'building_door' },
    { x: 640, z: 210, tag: 'sidewalk' }
  );
}

export function buildMountainFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  navAnchors: BiomeNavAnchor[]
): { start: Vec3; end: Vec3; pylons: ChairliftPylonSpec[] } {
  const rand = seeded(7109);

  // 1. Pylônes et gares du Télésiège Alpin
  const pylons: ChairliftPylonSpec[] = [];
  const dx = CHAIRLIFT_END.x - CHAIRLIFT_START.x;
  const dz = CHAIRLIFT_END.z - CHAIRLIFT_START.z;
  const yaw = Math.atan2(dx, dz);
  const steps = 8;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = CHAIRLIFT_START.x + dx * t;
    const pz = CHAIRLIFT_START.z + dz * t;
    const groundY = terrainHeightAt(px, pz);
    const cableY = CHAIRLIFT_START.y + 4.4 + (CHAIRLIFT_END.y - CHAIRLIFT_START.y) * t;
    const h = Math.max(5.5, cableY - groundY + 1.2);
    pylons.push({ x: px, y: groundY, z: pz, height: h, yaw, cableY });
    props.push({
      kind: 'chairlift_pylon',
      x: px,
      y: groundY,
      z: pz,
      w: 1.4,
      h,
      d: 1.4,
      rotY: yaw,
      district: 'montagnes_ouest',
    });
    pushBox(colliders, 'steel', px, groundY, pz, 1.1, h, 1.1, 'montagnes_ouest');
  }

  for (const station of [CHAIRLIFT_START, CHAIRLIFT_END]) {
    props.push({
      kind: 'chairlift_station',
      x: station.x,
      y: terrainHeightAt(station.x, station.z),
      z: station.z,
      w: 8.2,
      h: 4.8,
      d: 7.4,
      rotY: yaw,
      district: 'montagnes_ouest',
    });
  }

  // 2. Portiques de départ/arrivée, tremplins et banderoles de slalom des 2 pistes de luge
  for (const track of SLED_TRACKS) {
    const startPt = track.points[0];
    const nextPt = track.points[1];
    const startYaw = Math.atan2(nextPt.x - startPt.x, nextPt.z - startPt.z);
    props.push({
      kind: 'sled_gate',
      id: `sled-start-${track.id}`,
      x: startPt.x,
      y: terrainHeightAt(startPt.x, startPt.z),
      z: startPt.z,
      w: track.points[0].width * 0.72,
      h: 4.2,
      d: 1.2,
      rotY: startYaw,
      district: 'montagnes_ouest',
      accent: track.id === 'lynx' ? 0x35c9ff : 0xff773b,
      label: `DÉPART · ${track.name}`,
    });

    const endPt = track.points[track.points.length - 1];
    const prevEnd = track.points[track.points.length - 2];
    const endYaw = Math.atan2(endPt.x - prevEnd.x, endPt.z - prevEnd.z);
    props.push({
      kind: 'sled_gate',
      id: `sled-finish-${track.id}`,
      x: endPt.x,
      y: terrainHeightAt(endPt.x, endPt.z),
      z: endPt.z,
      w: endPt.width * 0.75,
      h: 4.2,
      d: 1.2,
      rotY: endYaw,
      district: 'montagnes_ouest',
      accent: 0x62f29b,
      label: `ARRIVÉE · ${track.name}`,
    });

    // Tremplins en bois + jalons orange fluo en bordure de piste
    for (let i = 1; i < track.points.length - 1; i++) {
      const p = track.points[i];
      const n = track.points[i + 1];
      const segYaw = Math.atan2(n.x - p.x, n.z - p.z);
      const sideX = Math.cos(segYaw);
      const sideZ = -Math.sin(segYaw);
      for (const s of [-1, 1] as const) {
        const bx = p.x + sideX * s * (p.width * 0.48);
        const bz = p.z + sideZ * s * (p.width * 0.48);
        props.push({
          kind: 'sled_banner',
          x: bx,
          y: terrainHeightAt(bx, bz),
          z: bz,
          w: 0.6,
          h: 2.1,
          d: 2.8,
          rotY: segYaw,
          district: 'montagnes_ouest',
          accent: track.id === 'lynx' ? 0x38cfff : 0xff6e2b,
        });
      }
      if (p.jumpBoost) {
        props.push({
          kind: 'sled_ramp',
          x: p.x,
          y: terrainHeightAt(p.x, p.z),
          z: p.z,
          w: p.width * 0.56,
          h: 0.9,
          d: 6.2,
          rotY: segYaw,
          district: 'montagnes_ouest',
        });
      }
    }
  }

  // 3. Passerelle alpine près du lac gelé d'altitude
  const pondDockY = ALPINE_POND_CENTER.y + 0.3;
  props.push({
    kind: 'wood_bridge',
    x: ALPINE_POND_CENTER.x + 28,
    y: pondDockY,
    z: ALPINE_POND_CENTER.z - 22,
    w: 11,
    h: 0.4,
    d: 3.6,
    rotY: 0.45,
    district: 'montagnes_ouest',
    label: 'PONT DU LAC GELÉ',
  });

  // Braseros chauds devant les chalets
  for (const [bx, bz] of [
    [-524, 18],
    [-792, -10],
  ]) {
    const by = terrainHeightAt(bx, bz);
    props.push({ kind: 'brazier', x: bx, y: by, z: bz, w: 0.9, h: 1.2, d: 0.9, rotY: 0, district: 'montagnes_ouest' });
    pushBox(colliders, 'brazier', bx, by, bz, 0.9, 1.2, 0.9, 'montagnes_ouest');
  }

  // 3b. Véhicules alpins statiques (non conduisibles : dameuses, motoneiges, 4×4 chasse-neige) & bonhommes de neige
  const canPlaceAlpineProp = (px: number, pz: number): boolean => {
    const surf = terrainSurfaceAt(px, pz);
    if (surf === 'sled_track' || surf === 'ice_pond') return false;
    if (isInsideTransitClearance(px, pz)) return false;
    if (buildings.some((b) => Math.abs(px - b.x) < b.w * 0.58 + 2.2 && Math.abs(pz - b.z) < b.d * 0.58 + 2.2)) {
      return false;
    }
    return terrainNormalAt(px, pz).y >= 0.78;
  };

  // Dameuses / chenillettes statiques près de l'esplanade et du sommet
  const groomerSpots: readonly [number, number, number][] = [
    [-556, 36, 0.35],
    [-564, -46, -0.52],
    [-788, -36, 1.1],
  ];
  for (const [gx, gz, gRot] of groomerSpots) {
    if (!canPlaceAlpineProp(gx, gz)) continue;
    const gy = terrainHeightAt(gx, gz);
    props.push({
      kind: 'snow_groomer',
      x: gx,
      y: gy,
      z: gz,
      w: 3.4,
      h: 2.8,
      d: 5.4,
      rotY: gRot,
      district: 'montagnes_ouest',
      accent: 0xd93b2b,
    });
    pushBox(colliders, 'vehicle', gx, gy, gz, 3.3, 2.7, 5.0, 'montagnes_ouest');
  }

  // 4×4 alpins de secours (non conduisibles) garés à la station de base
  const alpine4x4Spots: readonly [number, number, number][] = [
    [-518, -28, Math.PI / 2],
    [-518, 32, Math.PI / 2 - 0.18],
    [-546, 52, 0.25],
  ];
  for (const [vx, vz, vRot] of alpine4x4Spots) {
    if (!canPlaceAlpineProp(vx, vz)) continue;
    const vy = terrainHeightAt(vx, vz);
    props.push({
      kind: 'parked_alpine_4x4',
      x: vx,
      y: vy,
      z: vz,
      w: 2.15,
      h: 2.05,
      d: 4.75,
      rotY: vRot,
      district: 'montagnes_ouest',
      accent: 0xe8edf2,
    });
    pushBox(colliders, 'vehicle', vx, vy, vz, 2.2, 2.0, 4.6, 'montagnes_ouest');
  }

  // Motoneiges statiques garées près des chalets et du lac gelé
  const snowmobileSpots: readonly [number, number, number][] = [
    [-532, 24, -0.6],
    [-528, 28, -0.45],
    [-548, -22, 0.8],
    [-612, 256, 2.2],
    [-798, -2, 1.4],
    [-802, -32, 0.9],
  ];
  for (const [sx, sz, sRot] of snowmobileSpots) {
    if (!canPlaceAlpineProp(sx, sz)) continue;
    const sy = terrainHeightAt(sx, sz);
    props.push({
      kind: 'parked_snowmobile',
      x: sx,
      y: sy,
      z: sz,
      w: 1.15,
      h: 1.2,
      d: 2.7,
      rotY: sRot,
      district: 'montagnes_ouest',
      accent: sRot > 0 ? 0x2a78c9 : 0xe3542b,
    });
    pushBox(colliders, 'vehicle', sx, sy, sz, 1.25, 1.15, 2.5, 'montagnes_ouest');
  }

  // Bonhommes de neige autour des chalets, du lac gelé et des clairières alpines
  const snowmanSpots: readonly [number, number, number][] = [
    [-526, 10, 0.5],
    [-544, 18, -0.4],
    [-552, -16, 0.9],
    [-572, 24, 1.2],
    [-592, -32, -0.8],
    [-604, 248, 2.5],
    [-656, 260, -1.7],
    [-644, 304, 0.2],
    [-786, -6, 1.8],
    [-812, -26, 0.4],
    [-796, -42, -0.5],
    [-678, -68, 1.1],
    [-622, 68, -1.2],
    [-718, 118, 0.7],
  ];
  const scarfColors = [0xd93b32, 0x2b7ec9, 0x3b8f52, 0xe69f28, 0x8a42a8];
  snowmanSpots.forEach(([smx, smz, smRot], idx) => {
    if (!canPlaceAlpineProp(smx, smz)) return;
    const smy = terrainHeightAt(smx, smz);
    props.push({
      kind: 'snowman',
      x: smx,
      y: smy,
      z: smz,
      w: 1.1,
      h: 2.05,
      d: 1.1,
      rotY: smRot,
      district: 'montagnes_ouest',
      accent: scarfColors[idx % scarfColors.length],
    });
    pushBox(colliders, 'snowman', smx, smy, smz, 1.0, 1.9, 1.0, 'montagnes_ouest');
  });

  // 4. Sapins alpins enneigés & rochers granitiques hors pistes
  let treeCount = 0;
  let attempts = 0;
  while (treeCount < 480 && attempts < 2600) {
    attempts++;
    const x = -838 + rand() * 322;
    const z = -475 + rand() * 950;
    const surf = terrainSurfaceAt(x, z);
    if (surf === 'sled_track' || surf === 'ice_pond' || surf === 'rock' || surf === 'gravel_path') continue;
    const y = terrainHeightAt(x, z);
    if (y > 41) continue;
    if (Math.abs(z - -8) < 12 && Math.abs(x - -665) < 140) continue; // Couloir libre sous le télésiège
    if (buildings.some((b) => Math.abs(x - b.x) < b.w * 0.75 + 4 && Math.abs(z - b.z) < b.d * 0.75 + 4)) continue;
    if (isInsideTransitClearance(x, z)) continue;
    const n = terrainNormalAt(x, z);
    if (n.y < 0.76) continue;
    trees.push({
      x,
      y,
      z,
      scale: 0.78 + rand() * 0.56,
      rotY: rand() * Math.PI * 2,
      district: 'montagnes_ouest',
      kind: 'snow_pine',
      solid: true,
    });
    treeCount++;
  }

  for (let i = 0; i < 65; i++) {
    const rx = -835 + rand() * 320;
    const rz = -470 + rand() * 940;
    if (terrainSurfaceAt(rx, rz) === 'sled_track' || isInsideTransitClearance(rx, rz)) continue;
    const ry = terrainHeightAt(rx, rz);
    const s = 1.4 + rand() * 2.4;
    props.push({ kind: 'boulder', x: rx, y: ry, z: rz, w: s, h: s * 0.75, d: s, rotY: rand() * 6, district: 'montagnes_ouest' });
    if (s > 2.2) pushBox(colliders, 'rock', rx, ry, rz, s * 0.85, s * 0.65, s * 0.85, 'montagnes_ouest');
  }

  navAnchors.push(
    { x: -532, z: 4, tag: 'building_door' },
    { x: -540, z: -48, tag: 'sidewalk' },
    { x: -796, z: -18, tag: 'building_door' }
  );

  return { start: { ...CHAIRLIFT_START }, end: { ...CHAIRLIFT_END }, pylons };
}
