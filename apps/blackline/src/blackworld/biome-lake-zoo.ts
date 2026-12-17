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

import { type BiomeNavAnchor, type BiomePropKind, type BiomePropSpec, CHAIRLIFT_END, CHAIRLIFT_START, type ChairliftPylonSpec, type GrassTuftPlacement, isInsideTransitClearance, PIER_XS, type PierSpec, pushBox, ZOO_ENCLOSURES, type ZooPlaqueSpec, type ZooTrainStation } from "./biome-layout-types.ts";

export function buildNorthLakeFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  navAnchors: BiomeNavAnchor[]
): PierSpec[] {
  const rand = seeded(8353);
  const piers: PierSpec[] = [];
  const pierNames = [
    'PONTON OUEST DES SAULES',
    'PONTON DES BARQUES',
    'GRAND PONTON CENTRAL',
    'PONTON DU BELVÉDÈRE',
    'PONTON EST DES ROSEAUX',
  ];

  // 1. 5 grands pontons en bois sur pilotis s'avançant sur le Lac Boréal
  PIER_XS.forEach((px, idx) => {
    const zStart = -516;
    const zEnd = -562;
    const deckY = LAKE_WATER_Y + 0.78; // +0.43 m net au-dessus de l'eau
    const centerZ = (zStart + zEnd) / 2;
    const len = zStart - zEnd;
    const width = 5.4;
    const headW = 11.4;
    const headD = 6.2;

    props.push({
      kind: 'pier',
      id: `pier-${idx}`,
      x: px,
      y: deckY,
      z: centerZ,
      w: width,
      h: 0.24,
      d: len,
      rotY: 0,
      district: 'lac_nord',
      label: pierNames[idx],
    });
    // Tablier principal du ponton + plateforme terminale en T
    pushBox(colliders, 'pier', px, deckY - 0.16, centerZ, width, 0.24, len + 2, 'lac_nord', { topWalkable: true });
    pushBox(colliders, 'pier', px, deckY - 0.16, zEnd - headD / 2, headW, 0.24, headD, 'lac_nord', { topWalkable: true });
    // Rampe d'accès douce depuis la berge (-514 à -517)
    pushBox(colliders, 'pier', px, deckY - 0.34, zStart + 2.0, width, 0.22, 4.2, 'lac_nord', { topWalkable: true });
    // Banc & lanternes sur chaque ponton
    props.push({
      kind: 'park_bench',
      x: px - headW * 0.28,
      y: deckY + 0.08,
      z: zEnd - headD * 0.45,
      w: 2.0,
      h: 0.9,
      d: 0.7,
      rotY: 0,
      district: 'lac_nord',
    });
    for (const sx of [-headW * 0.42, headW * 0.42]) {
      props.push({
        kind: 'lantern_post',
        x: px + sx,
        y: deckY + 0.08,
        z: zEnd - headD * 0.75,
        w: 0.4,
        h: 2.6,
        d: 0.4,
        rotY: 0,
        district: 'lac_nord',
      });
    }

    piers.push({
      id: `pier-${idx}`,
      name: pierNames[idx],
      x: px,
      zStart,
      zEnd: zEnd - headD,
      width,
      deckY: deckY + 0.08,
      headW,
      headD,
      fishSpot: { x: px, y: deckY + 0.08, z: zEnd - headD + 0.4 },
      boatSpawn: { x: px - 5.8, y: LAKE_WATER_Y + 0.14, z: zEnd - 2.4 },
      kayakSpawn: { x: px + 5.8, y: LAKE_WATER_Y + 0.14, z: zEnd - 2.4 },
    });
    navAnchors.push({ x: px, z: -512, tag: 'sidewalk' });
  });

  // 2. Promenade littorale : bancs et lanternes le long de z = -509 (hors gabarit T3/Métro)
  for (let x = -440; x <= 440; x += 55) {
    if (PIER_XS.some((px) => Math.abs(x - px) < 12)) continue;
    if (!isInsideTransitClearance(x, -509)) {
      const py = terrainHeightAt(x, -509);
      props.push({ kind: 'lantern_post', x, y: py, z: -509, w: 0.4, h: 3.1, d: 0.4, rotY: 0, district: 'lac_nord' });
    }
    if (!isInsideTransitClearance(x + 10, -509)) {
      const pyB = terrainHeightAt(x + 10, -509);
      props.push({ kind: 'park_bench', x: x + 10, y: pyB, z: -509, w: 2.0, h: 0.9, d: 0.7, rotY: 0, district: 'lac_nord' });
      pushBox(colliders, 'bench', x + 10, pyB, -509, 1.8, 0.85, 0.7, 'lac_nord');
    }
  }

  // 3. Trois Îles Visitables alignées sur LAKE_ISLANDS (Phare Ouest, Kiosque Est & Mini-Île aux Pins centrale)
  const westIsl = LAKE_ISLANDS[0];
  const eastIsl = LAKE_ISLANDS[1];
  const miniIsl = LAKE_ISLANDS[2];

  const lhY = terrainHeightAt(westIsl.x, westIsl.z);
  props.push({
    kind: 'lighthouse',
    x: westIsl.x,
    y: lhY,
    z: westIsl.z,
    w: 5.2,
    h: 15.5,
    d: 5.2,
    rotY: 0,
    district: 'lac_nord',
    label: 'PHARE DU LAC BORÉAL',
  });
  pushBox(colliders, 'wall', westIsl.x, lhY, westIsl.z, 4.8, 12, 4.8, 'lac_nord');

  const gazY = terrainHeightAt(eastIsl.x, eastIsl.z);
  props.push({
    kind: 'gazebo',
    x: eastIsl.x,
    y: gazY,
    z: eastIsl.z,
    w: 7.4,
    h: 4.5,
    d: 7.4,
    rotY: 0.3,
    district: 'lac_nord',
    label: 'KIOSQUE DE L’ÎLE ORIENTALE',
  });

  // Aménagement de la nouvelle Mini-Île aux Pins (brasero, banc panoramique, lanterne & rochers côtiers)
  const miniY = terrainHeightAt(miniIsl.x, miniIsl.z);
  props.push({
    kind: 'brazier',
    x: miniIsl.x,
    y: miniY,
    z: miniIsl.z,
    w: 0.95,
    h: 1.2,
    d: 0.95,
    rotY: 0,
    district: 'lac_nord',
    label: 'FEU DE CAMP · MINI-ÎLE AUX PINS',
  });
  pushBox(colliders, 'brazier', miniIsl.x, miniY, miniIsl.z, 0.95, 1.2, 0.95, 'lac_nord');
  const miniBenchY = terrainHeightAt(miniIsl.x - 4.2, miniIsl.z + 3.4);
  props.push({
    kind: 'park_bench',
    x: miniIsl.x - 4.2,
    y: miniBenchY,
    z: miniIsl.z + 3.4,
    w: 2.0,
    h: 0.9,
    d: 0.7,
    rotY: 0.65,
    district: 'lac_nord',
  });
  pushBox(colliders, 'bench', miniIsl.x - 4.2, miniBenchY, miniIsl.z + 3.4, 1.8, 0.85, 0.7, 'lac_nord');
  props.push({
    kind: 'lantern_post',
    x: miniIsl.x + 4.4,
    y: terrainHeightAt(miniIsl.x + 4.4, miniIsl.z + 4.2),
    z: miniIsl.z + 4.2,
    w: 0.4,
    h: 2.8,
    d: 0.4,
    rotY: 0,
    district: 'lac_nord',
  });
  for (const [rxOff, rzOff, rs] of [
    [-9.5, -5.5, 1.8],
    [8.8, -6.2, 1.6],
    [10.2, 3.8, 1.4],
  ] as const) {
    const rx = miniIsl.x + rxOff;
    const rz = miniIsl.z + rzOff;
    const ry = terrainHeightAt(rx, rz);
    props.push({ kind: 'boulder', x: rx, y: ry, z: rz, w: rs, h: rs * 0.7, d: rs, rotY: rxOff, district: 'lac_nord' });
  }

  // Mini-pontons de débarquement sur les 3 îles
  for (const isl of LAKE_ISLANDS) {
    const pierLen = isl.id === 'center_mini' ? 11 : 14;
    props.push({
      kind: 'pier',
      x: isl.x,
      y: LAKE_WATER_Y + 0.75,
      z: isl.pierZ,
      w: 4.8,
      h: 0.24,
      d: pierLen,
      rotY: 0,
      district: 'lac_nord',
    });
    pushBox(colliders, 'pier', isl.x, LAKE_WATER_Y + 0.59, isl.pierZ, 4.8, 0.24, pierLen, 'lac_nord', { topWalkable: true });
  }

  // 4. Bouées de navigation & nénuphars aquatiques
  for (let i = 0; i < 12; i++) {
    const bx = -390 + i * 70;
    const bz = -628 + Math.sin(i * 1.4) * 38;
    if (waterLevelAt(bx, bz) !== null) {
      props.push({
        kind: 'buoy',
        x: bx,
        y: LAKE_WATER_Y,
        z: bz,
        w: 0.9,
        h: 1.5,
        d: 0.9,
        rotY: 0,
        district: 'lac_nord',
        accent: i % 2 === 0 ? 0xff4938 : 0x5be38c,
      });
    }
  }
  for (let i = 0; i < 75; i++) {
    const lx = -450 + rand() * 900;
    const lz = -590 + rand() * 62;
    const wl = waterLevelAt(lx, lz);
    if (wl !== null && wl - terrainHeightAt(lx, lz) < 1.65) {
      props.push({
        kind: 'lilypad',
        x: lx,
        y: wl + 0.02,
        z: lz,
        w: 0.65 + rand() * 0.55,
        h: 0.05,
        d: 0.65 + rand() * 0.55,
        rotY: rand() * Math.PI * 2,
        district: 'lac_nord',
      });
    }
  }

  // 5. Saules pleureurs, bouleaux, pins & roseaux le long de la rive Sud et des 3 îles
  for (let i = 0; i < 312; i++) {
    const onIsland = i < 66;
    let tx: number;
    let tz: number;
    if (onIsland) {
      const isl = i < 24 ? westIsl : i < 48 ? eastIsl : miniIsl;
      const a = rand() * Math.PI * 2;
      const minR = isl.id === 'center_mini' ? 5.2 : 8.5;
      const maxR = isl.id === 'center_mini' ? 12.5 : 22.5;
      const r = minR + rand() * (maxR - minR);
      tx = isl.x + Math.cos(a) * r;
      tz = isl.z + Math.sin(a) * r;
    } else {
      tx = -475 + rand() * 950;
      tz = -542 + rand() * 38;
    }
    const y = terrainHeightAt(tx, tz);
    if (y < LAKE_WATER_Y - 0.35) continue;
    if (buildings.some((b) => Math.abs(tx - b.x) < b.w * 0.72 + 3 && Math.abs(tz - b.z) < b.d * 0.72 + 3)) continue;
    if (PIER_XS.some((px) => Math.abs(tx - px) < 7 && tz < -510)) continue;
    if (Math.abs(tx - -214) < 7 && Math.abs(tz - -708) < 7) continue;
    if (isInsideTransitClearance(tx, tz)) continue;

    const nearWater = y <= LAKE_WATER_Y + 0.55;
    const kind: TreeKind = nearWater
      ? rand() < 0.74
        ? 'reed'
        : 'willow'
      : rand() < 0.45
        ? 'birch'
        : rand() < 0.78
          ? 'willow'
          : 'pine';
    trees.push({
      x: tx,
      y,
      z: tz,
      scale: kind === 'reed' ? 0.9 + rand() * 0.5 : 0.85 + rand() * 0.45,
      rotY: rand() * Math.PI * 2,
      district: 'lac_nord',
      kind,
      solid: kind !== 'reed',
    });
  }

  return piers;
}

export function buildSouthZooFeatures(
  buildings: readonly BuildingSpec[],
  trees: TreePlacement[],
  props: BiomePropSpec[],
  colliders: Prop[],
  grass: GrassTuftPlacement[],
  navAnchors: BiomeNavAnchor[]
): {
  plaques: ZooPlaqueSpec[];
  trainWaypoints: Vec3[];
  trainStations: ZooTrainStation[];
  aviaryGate: { x: number; y: number; z: number; minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const rand = seeded(9929);

  // 1. Grande Arche d'entrée du Bio-Zoo Sud (x = 0, z = 515 : dégagée des rails T3 z=504 et B3 z=528)
  props.push({
    kind: 'zoo_arch',
    x: 0,
    y: 0,
    z: 515,
    w: 18,
    h: 7.4,
    d: 3.4,
    rotY: 0,
    district: 'zoo_sud',
    label: 'GRAND BIO-ZOO DE BLACKOWL',
  });
  pushBox(colliders, 'wall', -7.8, 0, 515, 2.2, 6.8, 2.8, 'zoo_sud');
  pushBox(colliders, 'wall', 7.8, 0, 515, 2.2, 6.8, 2.8, 'zoo_sud');

  // 2. Clôtures, parois vitrées blindées & grande volière visitable
  const aviarySpec = ZOO_ENCLOSURES.find((e) => e.id === 'voliere')!;
  const aviaryGate = {
    x: aviarySpec.gateX ?? -240,
    y: 0,
    z: aviarySpec.gateZ ?? 728,
    minX: aviarySpec.minX,
    maxX: aviarySpec.maxX,
    minZ: aviarySpec.minZ,
    maxZ: aviarySpec.maxZ,
  };

  for (const enc of ZOO_ENCLOSURES) {
    const cx = (enc.minX + enc.maxX) / 2;
    const cz = (enc.minZ + enc.maxZ) / 2;
    const ew = enc.maxX - enc.minX;
    const ed = enc.maxZ - enc.minZ;
    const isGlassSide = enc.fenceStyle === 'glass' || enc.fenceStyle === 'aquarium';
    const fenceKind: BiomePropKind =
      enc.fenceStyle === 'rock'
        ? 'zoo_fence_rock'
        : isGlassSide
          ? 'zoo_glass'
          : 'zoo_fence_wood';

    const fenceH = enc.fenceStyle === 'aviary' ? 2.8 : isGlassSide ? 2.5 : 1.55;
    const colliderKind: Prop['kind'] = isGlassSide ? 'zoo_glass' : 'railing';

    // Bordure Nord (faisant face aux allées de visite z = 558 / z = 728)
    if (enc.hasWalkInGate && enc.gateX !== undefined) {
      const gw = 5.4;
      const leftW = enc.gateX - gw / 2 - enc.minX;
      const rightW = enc.maxX - (enc.gateX + gw / 2);
      props.push({
        kind: fenceKind,
        x: enc.minX + leftW / 2,
        y: 0,
        z: enc.minZ,
        w: leftW,
        h: fenceH,
        d: 0.36,
        rotY: 0,
        district: 'zoo_sud',
      });
      props.push({
        kind: fenceKind,
        x: enc.maxX - rightW / 2,
        y: 0,
        z: enc.minZ,
        w: rightW,
        h: fenceH,
        d: 0.36,
        rotY: 0,
        district: 'zoo_sud',
      });
      pushBox(colliders, colliderKind, enc.minX + leftW / 2, 0, enc.minZ, leftW, fenceH + 0.5, 0.45, 'zoo_sud', { noVault: true });
      pushBox(colliders, colliderKind, enc.maxX - rightW / 2, 0, enc.minZ, rightW, fenceH + 0.5, 0.45, 'zoo_sud', { noVault: true });
    } else {
      props.push({ kind: fenceKind, x: cx, y: 0, z: enc.minZ, w: ew, h: fenceH, d: 0.36, rotY: 0, district: 'zoo_sud' });
      pushBox(colliders, colliderKind, cx, 0, enc.minZ, ew, fenceH + 0.6, 0.45, 'zoo_sud', { noVault: true });
    }

    // Bords Sud, Est, Ouest
    props.push({ kind: fenceKind, x: cx, y: 0, z: enc.maxZ, w: ew, h: fenceH, d: 0.36, rotY: 0, district: 'zoo_sud' });
    props.push({ kind: fenceKind, x: enc.minX, y: 0, z: cz, w: 0.36, h: fenceH, d: ed, rotY: 0, district: 'zoo_sud' });
    props.push({ kind: fenceKind, x: enc.maxX, y: 0, z: cz, w: 0.36, h: fenceH, d: ed, rotY: 0, district: 'zoo_sud' });
    pushBox(colliders, colliderKind, cx, 0, enc.maxZ, ew, fenceH + 0.6, 0.45, 'zoo_sud', { noVault: true });
    pushBox(colliders, colliderKind, enc.minX, 0, cz, 0.45, fenceH + 0.6, ed, 'zoo_sud', { noVault: true });
    pushBox(colliders, colliderKind, enc.maxX, 0, cz, 0.45, fenceH + 0.6, ed, 'zoo_sud', { noVault: true });

    // Grande Volière : arches d'acier & verrière dôme couvrant tout l'enclos
    if (enc.fenceStyle === 'aviary') {
      const archCount = 10;
      for (let i = 0; i <= archCount; i++) {
        const ax = enc.minX + (ew * i) / archCount;
        props.push({
          kind: 'aviary_rib',
          x: ax,
          y: 0,
          z: cz,
          w: 0.65,
          h: 22,
          d: ed,
          rotY: 0,
          district: 'zoo_sud',
        });
      }
    }
  }

  // 3. 18 Plaques pédagogiques interactives [E] devant chaque enclos
  const plaqueDefs: Omit<ZooPlaqueSpec, 'y'>[] = [
    {
      id: 'plaque-lion',
      enclosureId: 'savane',
      title: 'LION D’AFRIQUE',
      species: 'Panthera leo',
      habitat: 'Savanes herbeuses & acacias',
      diet: 'Carnivore (grands herbivores)',
      status: 'VULNÉRABLE',
      description: 'Le seul grand félin vivant en groupe social structuré. Les lionnes coordonnent la chasse au crépuscule tandis que le mâle protège le territoire.',
      x: -410,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-girafe',
      enclosureId: 'savane',
      title: 'GIRAFE RÉTICULÉE',
      species: 'Giraffa camelopardalis',
      habitat: 'Savane arborée',
      diet: 'Herbivore folivore (feuilles d’acacia)',
      status: 'VULNÉRABLE',
      description: 'Plus grand mammifère terrestre (jusqu’à 5,5 m). Sa langue bleutée de 45 cm saisit les feuilles tendres entre les épines des acacias.',
      x: -355,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-elephant',
      enclosureId: 'savane',
      title: 'ÉLÉPHANT DE SAVANE',
      species: 'Loxodonta africana',
      habitat: 'Plaines & points d’eau',
      diet: 'Herbivore (150 kg de végétaux / jour)',
      status: 'EN DANGER',
      description: 'Mammifère doté d’une mémoire exceptionnelle. Sa trompe compte plus de 40 000 muscles et sert aussi bien à respirer sous l’eau qu’à communiquer.',
      x: -300,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-ours-polaire',
      enclosureId: 'banquise',
      title: 'OURS POLAIRE',
      species: 'Ursus maritimus',
      habitat: 'Banquise arctique & eaux glacées',
      diet: 'Carnivore marin',
      status: 'VULNÉRABLE',
      description: 'Nageur d’endurance capable de parcourir plus de 60 km d’une traite. Sa fourrure translucide piège le rayonnement solaire sur sa peau noire.',
      x: -172,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-manchot',
      enclosureId: 'banquise',
      title: 'MANCHOT EMPEREUR & ROYAL',
      species: 'Aptenodytes forsteri',
      habitat: 'Côtes antarctiques',
      diet: 'Piscivore (poissons & krill)',
      status: 'QUASI MENACÉ',
      description: 'Oiseau incapable de voler mais véritable torpille aquatique, atteignant 35 km/h sous l’eau grâce à ses ailes transformées en nageoires.',
      x: -118,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-phoque',
      enclosureId: 'banquise',
      title: 'PHOCUE VEAU-MARIN',
      species: 'Phoca vitulina',
      habitat: 'Eaux côtières froides',
      diet: 'Piscivore',
      status: 'PRÉOCCUPATION MINEURE',
      description: 'Ses moustaches ultrasensibles (vibrisses) détectent les remous hydrodynamiques laissés par les poissons jusqu’à 100 m dans l’obscurité.',
      x: -66,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-ours-brun',
      enclosureId: 'canyon',
      title: 'OURS BRUN DES MONTAGNES',
      species: 'Ursus arctos',
      habitat: 'Forêts de conifères & torrents',
      diet: 'Omnivore (baies, racines, saumons)',
      status: 'PROTÉGÉ',
      description: 'Grand plantigrade des reliefs tempérés. À l’approche de l’hiver, son métabolisme ralentit en hivernation pour économiser ses réserves.',
      x: 68,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-loup',
      enclosureId: 'canyon',
      title: 'LOUP GRIS',
      species: 'Canis lupus',
      habitat: 'Massifs forestiers & canyons',
      diet: 'Carnivore grégaire',
      status: 'PROTÉGÉ',
      description: 'La meute s’organise autour d’un couple reproducteur et régule naturellement les populations de cervidés dans les écosystèmes montagnards.',
      x: 122,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-cerf',
      enclosureId: 'canyon',
      title: 'CERF ÉLAPHE & BOUQUETIN',
      species: 'Cervus elaphus',
      habitat: 'Clairières & corniches rocheuses',
      diet: 'Herbivore',
      status: 'PRÉOCCUPATION MINEURE',
      description: 'Les bois osseux du cerf tombent et repoussent intégralement chaque printemps à un rythme pouvant dépasser 2 cm par jour.',
      x: 176,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-tigre',
      enclosureId: 'marais',
      title: 'TIGRE DU BENGALE',
      species: 'Panthera tigris tigris',
      habitat: 'Mangroves & jungles humides',
      diet: 'Carnivore solitaire',
      status: 'EN DANGER',
      description: 'Contrairement à la majorité des félins, le tigre adore l’eau et nage aisément entre les îlots des marais. Chaque robe rayée est unique.',
      x: 300,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-croco',
      enclosureId: 'marais',
      title: 'CROCODILE DU NIL',
      species: 'Crocodylus niloticus',
      habitat: 'Lagunes tropicales & berges boueuses',
      diet: 'Carnivore embusqué',
      status: 'PRÉOCCUPATION MINEURE',
      description: 'Reptile préhistorique pouvant rester immobile en apnée plus d’une heure, seuls ses yeux et narines émergeant à la surface du marigot.',
      x: 360,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-tortue',
      enclosureId: 'marais',
      title: 'TORTUE GÉANTE DES ALDABRA',
      species: 'Aldabrachelys gigantea',
      habitat: 'Prairies côtières & marais tièdes',
      diet: 'Herbivore',
      status: 'VULNÉRABLE',
      description: 'L’un des animaux terrestres à la plus longue espérance de vie connue (souvent plus de 150 ans), jouant un rôle clé de dispersion végétale.',
      x: 420,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-perroquet',
      enclosureId: 'voliere',
      title: 'ARA ROUGE & TOUCAN',
      species: 'Ara macao · Ramphastos toco',
      habitat: 'Canopée tropicale (Volière visitable)',
      diet: 'Frugivore & granivore',
      status: 'PROTÉGÉ',
      description: 'Entrez par le sas ! Leur bec surdimensionné mais léger sert de régulateur thermique et de pince précise pour atteindre les fruits en bout de branche.',
      x: -310,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-flamant',
      enclosureId: 'voliere',
      title: 'FLAMANT ROSE & AIGLE ROYAL',
      species: 'Phoenicopterus roseus · Aquila chrysaetos',
      habitat: 'Lagunes salées & hauts perchoirs',
      diet: 'Filtreur (flamant) / Rapace (aigle)',
      status: 'PROTÉGÉ',
      description: 'Les pigments caroténoïdes contenus dans l’alimentation des flamants donnent progressivement leur couleur corail emblématique à leur plumage.',
      x: -170,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-dauphin',
      enclosureId: 'lagon',
      title: 'GRAND DAUPHIN & RAIE MANTA',
      species: 'Tursiops truncatus · Mobula birostris',
      habitat: 'Lagon corallien profond',
      diet: 'Piscivore / Planctonophage',
      status: 'PROTÉGÉ',
      description: 'Observez-les nager derrière la paroi vitrée panoramique : le dauphin s’oriente par écholocalisation haute fréquence tandis que la raie manta plane gracieusement.',
      x: 165,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-raie',
      enclosureId: 'lagon',
      title: 'REQUIN-MARTEAU & TORTUE MARINE',
      species: 'Sphyrna mokarran · Chelonia mydas',
      habitat: 'Lagon corallien & récifs protégés',
      diet: 'Piscivore / Herbivore marin',
      status: 'EN DANGER',
      description: 'Le céphalofoil en T du requin-marteau offre un champ visuel à 360° tandis que la tortue verte parcourt des milliers de kilomètres entre herbiers et plages.',
      x: 315,
      z: 724,
      rotY: 0,
    },
    {
      id: 'plaque-rhino-hippo',
      enclosureId: 'savane',
      title: 'RHINOCÉROS BLANC & HIPPOPOTAME',
      species: 'Ceratotherium simum · Hippopotamus amphibius',
      habitat: 'Plaines herbeuses & points d’eau',
      diet: 'Herbivore massif',
      status: 'VULNÉRABLE',
      description: 'Deux géants d’Afrique : le rhinocéros arbore une double corne de kératine pure et l’hippopotame régule sa température en passant la journée dans les bassins.',
      x: -290,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-panda-kangourou',
      enclosureId: 'canyon',
      title: 'PANDA GÉANT & KANGOUROU ROUX',
      species: 'Ailuropoda melanoleuca · Osphranter rufus',
      habitat: 'Forêts de bambous & canyons tempérés',
      diet: 'Herbivore',
      status: 'VULNÉRABLE / PROTÉGÉ',
      description: 'Le panda géant consomme jusqu’à 20 kg de bambou par jour, tandis que le kangourou utilise sa longue queue comme balancier lors de ses bonds.',
      x: 192,
      z: 554,
      rotY: 0,
    },
    {
      id: 'plaque-gorille',
      enclosureId: 'marais',
      title: 'GORILLE DOS ARGENTÉ',
      species: 'Gorilla gorilla',
      habitat: 'Forêts équatoriales & canopées denses',
      diet: 'Frugivore & folivore',
      status: 'EN DANGER CRITIQUE',
      description: 'Le mâle dominant reconnaissable à son pelage dorsal argenté protège son groupe familial avec calme et intelligence.',
      x: 452,
      z: 554,
      rotY: 0,
    },
  ];

  const plaques: ZooPlaqueSpec[] = plaqueDefs.map((p) => {
    const py = terrainHeightAt(p.x, p.z);
    props.push({
      kind: 'zoo_plaque',
      id: p.id,
      x: p.x,
      y: py,
      z: p.z,
      w: 0.9,
      h: 1.35,
      d: 0.55,
      rotY: p.rotY,
      district: 'zoo_sud',
      label: p.title,
    });
    pushBox(colliders, 'sign', p.x, py, p.z, 0.85, 1.3, 0.5, 'zoo_sud');
    return { ...p, y: py };
  });

  // 4. Tracé du Petit Train Électrique du Zoo (boucle fermée) & 4 gares
  const trainWaypoints: Vec3[] = [
    { x: 0, y: 0, z: 525 },
    { x: 465, y: 0, z: 525 },
    { x: 482, y: 0, z: 545 },
    { x: 482, y: 0, z: 680 },
    { x: 482, y: 0, z: 816 },
    { x: 465, y: 0, z: 834 },
    { x: 0, y: 0, z: 834 },
    { x: -465, y: 0, z: 834 },
    { x: -482, y: 0, z: 816 },
    { x: -482, y: 0, z: 680 },
    { x: -482, y: 0, z: 545 },
    { x: -465, y: 0, z: 525 },
  ];
  // Rails visuels le long de la boucle
  for (let i = 0; i < trainWaypoints.length; i++) {
    const a = trainWaypoints[i];
    const b = trainWaypoints[(i + 1) % trainWaypoints.length];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const ry = Math.atan2(b.x - a.x, b.z - a.z);
    props.push({
      kind: 'track_rail',
      x: (a.x + b.x) / 2,
      y: 0.03,
      z: (a.z + b.z) / 2,
      w: 1.45,
      h: 0.08,
      d: dist,
      rotY: ry,
      district: 'zoo_sud',
    });
  }
  const trainStations: ZooTrainStation[] = [
    { id: 'zoo-gare-centrale', name: 'GARE CENTRALE BIO-ZOO', x: 18, y: 0, z: 525, stopIndex: 0 },
    { id: 'zoo-gare-savane', name: 'HALTE SAVANE & BANQUISE', x: -482, y: 0, z: 680, stopIndex: 9 },
    { id: 'zoo-gare-lagon', name: 'GARE LAGON & VOLIÈRE', x: 0, y: 0, z: 834, stopIndex: 6 },
    { id: 'zoo-gare-marais', name: 'HALTE MARAIS TROPICAL', x: 482, y: 0, z: 680, stopIndex: 3 },
  ];
  for (const st of trainStations) {
    props.push({
      kind: 'zoo_station',
      x: st.x,
      y: 0,
      z: st.z,
      w: 5.5,
      h: 3.1,
      d: 3.8,
      rotY: Math.abs(st.x) > 400 ? Math.PI / 2 : 0,
      district: 'zoo_sud',
      label: st.name,
    });
  }

  // 5. Lampadaires, bancs ombragés & rochers d'enclos dans le Zoo
  for (const lz of [531, 712, 822]) {
    for (let lx = -430; lx <= 430; lx += 65) {
      props.push({ kind: 'lantern_post', x: lx, y: 0, z: lz, w: 0.35, h: 3.4, d: 0.35, rotY: 0, district: 'zoo_sud' });
      if (Math.abs(lx) > 20) {
        props.push({ kind: 'park_bench', x: lx + 12, y: 0, z: lz, w: 2.0, h: 0.9, d: 0.7, rotY: 0, district: 'zoo_sud' });
        pushBox(colliders, 'bench', lx + 12, 0, lz, 1.8, 0.85, 0.7, 'zoo_sud');
      }
    }
  }

  // Rochers décoratifs à l'intérieur des enclos
  for (const pool of ZOO_WATER_POOLS) {
    props.push({
      kind: 'boulder',
      x: pool.x + pool.rx * 0.82,
      y: terrainHeightAt(pool.x + pool.rx * 0.82, pool.z),
      z: pool.z,
      w: 3.2,
      h: 1.9,
      d: 2.8,
      rotY: 0.6,
      district: 'zoo_sud',
    });
  }

  // 6. Végétation thématique par enclos du Bio-Zoo & le long des allées
  const addZooPlant = (x: number, z: number, kind: TreeKind, scale: number) => {
    if (isInsideTransitClearance(x, z)) return;
    const y = terrainHeightAt(x, z);
    if (waterLevelAt(x, z) !== null && kind !== 'reed') return;
    trees.push({
      x,
      y,
      z,
      scale,
      rotY: rand() * Math.PI * 2,
      district: 'zoo_sud',
      kind,
      solid: kind !== 'fern' && kind !== 'reed',
    });
  };

  // Acacias de Savane
  for (let i = 0; i < 24; i++) {
    addZooPlant(-455 + rand() * 190, 568 + rand() * 120, i < 16 ? 'acacia' : 'bush', 0.9 + rand() * 0.45);
  }
  // Sapins enneigés de Banquise
  for (let i = 0; i < 18; i++) {
    addZooPlant(-210 + rand() * 180, 568 + rand() * 118, 'snow_pine', 0.78 + rand() * 0.42);
  }
  // Chênes & pins du Canyon tempéré
  for (let i = 0; i < 28; i++) {
    addZooPlant(28 + rand() * 182, 568 + rand() * 118, i % 2 === 0 ? 'pine' : 'oak', 0.85 + rand() * 0.45);
  }
  // Palmiers, saules, fougères & roseaux du Marais tropical
  for (let i = 0; i < 52; i++) {
    const px = 264 + rand() * 192;
    const pz = 568 + rand() * 118;
    const wl = waterLevelAt(px, pz);
    addZooPlant(px, pz, wl !== null ? 'reed' : i % 3 === 0 ? 'palm' : i % 3 === 1 ? 'fern' : 'willow', 0.88 + rand() * 0.48);
  }
  // Palmiers & fougères dans la Grande Volière & autour du Lagon
  for (let i = 0; i < 34; i++) {
    addZooPlant(-445 + rand() * 410, 738 + rand() * 68, i % 3 === 0 ? 'palm' : i % 3 === 1 ? 'fern' : 'bush', 0.85 + rand() * 0.42);
  }
  for (let i = 0; i < 38; i++) {
    const lx = 34 + rand() * 410;
    const lz = 738 + rand() * 68;
    const wl = waterLevelAt(lx, lz);
    addZooPlant(lx, lz, wl !== null ? 'reed' : i % 2 === 0 ? 'palm' : 'fern', 0.9 + rand() * 0.4);
  }
  // Arbres d'alignement le long des allées visiteurs
  for (let ax = -450; ax <= 450; ax += 45) {
    if (Math.abs(ax) < 22 || Math.abs(Math.abs(ax) - 235) < 12) continue;
    if (buildings.some((b) => Math.abs(ax - b.x) < b.w * 0.7 + 4 && b.z < 560)) continue;
    addZooPlant(ax, 548, 'beech', 0.92);
    addZooPlant(ax, 706, 'oak', 0.88);
  }

  // Herbes fleuries dans Savane, Canyon & Volière
  for (let i = 0; i < 750; i++) {
    const gx = -465 + rand() * 930;
    const gz = 556 + rand() * 260;
    if (waterLevelAt(gx, gz) !== null) continue;
    if (terrainSurfaceAt(gx, gz) === 'zoo_path') continue;
    grass.push({ x: gx, y: terrainHeightAt(gx, gz), z: gz, scale: 0.75 + rand() * 0.55, rotY: rand() * 6.28 });
  }

  navAnchors.push(
    { x: 0, z: 535, tag: 'plaza' },
    { x: -235, z: 535, tag: 'sidewalk' },
    { x: 235, z: 535, tag: 'sidewalk' },
    { x: 0, z: 715, tag: 'sidewalk' },
    { x: -235, z: 715, tag: 'sidewalk' },
    { x: 235, z: 715, tag: 'sidewalk' },
    { x: 0, z: 825, tag: 'sidewalk' }
  );

  return { plaques, trainWaypoints, trainStations, aviaryGate };
}
