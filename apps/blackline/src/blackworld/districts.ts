/**
 * Définition topographique et atmosphérique des 10 secteurs de BLACKWORLD :
 *  - Métropole centrale BLACKOWL (1 000 × 1 000 m, [-500..+500]) : 6 quartiers urbains
 *  - Extension périphérique sur les 4 façades cardinales ([-850..+850] jouables,
 *    grille de 18 × 18 chunks de 100 m couvrant [-900..+900]) :
 *      • EST   : Grande Forêt-Parc d'Émeraude (`foret_est`)
 *      • OUEST : Massif Alpin des Cimes & Luges (`montagnes_ouest`)
 *      • NORD  : Grand Lac Boréal, Pontons & Poissons (`lac_nord`)
 *      • SUD   : Grand Bio-Zoo de Blackowl (`zoo_sud`)
 */

import type { DistrictId, Vec2 } from '../types.ts';

export const CITY_SIZE = 1000;
export const CITY_HALF = CITY_SIZE / 2; // 500 m (ville centrale inchangée)
export const BLACKOWL_SIZE = 1700;
export const BLACKOWL_HALF = BLACKOWL_SIZE / 2; // 850 m (zone jouable étendue)
export const CHUNK_SIZE = 100;
export const CHUNK_GRID_HALF = 900;
export const CHUNKS_PER_AXIS = (CHUNK_GRID_HALF * 2) / CHUNK_SIZE; // 18 × 18 = 324 chunks
export const OWL_RADIUS = 175;

export interface DistrictSpec {
  id: DistrictId;
  name: string;
  short: string;
  tagline: string;
  description: string;
  accentHex: string;
  fogColor: number;
  fogDensity: number;
  skyTop: number;
  skyHorizon: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  groundColor: number;
  particleKind: 'urban' | 'pollen' | 'snow' | 'ember' | 'spray' | 'neon' | 'firefly' | 'petal';
  particleColor: number;
  dangerLevel: 0 | 1 | 2 | 3;
  factionName: string;
  fastTravel: Vec2;
  /** Vrai pour les 4 grands biomes naturels / parcs entourant Blackowl. */
  isPerimeterBiome?: boolean;
}

export const URBAN_DISTRICT_IDS: readonly DistrictId[] = [
  'owl',
  'sylva',
  'givremur',
  'apex_chantier',
  'port_aigue',
  'braise',
] as const;

export const PERIMETER_BIOME_IDS: readonly DistrictId[] = [
  'foret_est',
  'montagnes_ouest',
  'lac_nord',
  'zoo_sud',
] as const;

export const DISTRICT_IDS: readonly DistrictId[] = [
  ...URBAN_DISTRICT_IDS,
  ...PERIMETER_BIOME_IDS,
] as const;

export function isPerimeterBiome(id: DistrictId): boolean {
  return id === 'foret_est' || id === 'montagnes_ouest' || id === 'lac_nord' || id === 'zoo_sud';
}

export const DISTRICTS: Record<DistrictId, DistrictSpec> = {
  owl: {
    id: 'owl',
    name: 'QUARTIER OWL',
    short: 'OWL',
    tagline: 'CŒUR MÉTROPOLITAIN · PLACE CENTRALE',
    description: 'Tour Owl, boutiques BW, armurerie, cinéma, restaurants, bureaux et citoyens sous protection.',
    accentHex: '#d4b464',
    fogColor: 0x7c9094,
    fogDensity: 0.0028,
    skyTop: 0x2f5475,
    skyHorizon: 0xc9c2b2,
    sunColor: 0xffdeb0,
    sunIntensity: 3.4,
    hemiSky: 0xc8e0e6,
    hemiGround: 0x4b5349,
    groundColor: 0x5c6466,
    particleKind: 'urban',
    particleColor: 0xdfe4d6,
    dangerLevel: 0,
    factionName: 'Sentinelles d’Owl',
    fastTravel: { x: -44, z: 42 },
  },
  sylva: {
    id: 'sylva',
    name: 'SYLVA',
    short: 'SYLVA',
    tagline: 'QUARTIER VÉGÉTAL · CANOPÉE URBAINE',
    description: 'Forêt urbaine luxuriante, serres botaniques visitables, parcs et sentiers sous la canopée.',
    accentHex: '#7bc96f',
    fogColor: 0x6f8d7a,
    fogDensity: 0.0036,
    skyTop: 0x3b7379,
    skyHorizon: 0xb1ccb6,
    sunColor: 0xdff2d2,
    sunIntensity: 2.95,
    hemiSky: 0xc2e2cf,
    hemiGround: 0x3e5438,
    groundColor: 0x556b47,
    particleKind: 'pollen',
    particleColor: 0xc7eb9b,
    dangerLevel: 1,
    factionName: 'Rôdeurs de la Canopée',
    fastTravel: { x: -300, z: -284 },
  },
  givremur: {
    id: 'givremur',
    name: 'GIVREMUR',
    short: 'GIVREMUR',
    tagline: 'QUARTIER GLACÉ · SECTEUR POLAIRE',
    description: 'Avenues enneigées, glaces spéculaires, station cryogénique visitable et rafales arctiques.',
    accentHex: '#8cd8f5',
    fogColor: 0xaec7d4,
    fogDensity: 0.0038,
    skyTop: 0x4f789c,
    skyHorizon: 0xdcebf2,
    sunColor: 0xe6f4ff,
    sunIntensity: 3.55,
    hemiSky: 0xdcf0fa,
    hemiGround: 0x7d929e,
    groundColor: 0xc8dbe3,
    particleKind: 'snow',
    particleColor: 0xf0faff,
    dangerLevel: 2,
    factionName: 'Syndicat Cryo',
    fastTravel: { x: 180, z: -284 },
  },
  apex_chantier: {
    id: 'apex_chantier',
    name: 'APEX-CHANTIER',
    short: 'APEX',
    tagline: 'CHANTIER & CYBER-BUREAUX · SECTEUR EST',
    description: 'Gratte-ciel en construction, échafaudages verticaux, grues géantes et tours cyber-bureaux néon.',
    accentHex: '#46e8c8',
    fogColor: 0x617382,
    fogDensity: 0.0031,
    skyTop: 0x263f5c,
    skyHorizon: 0x99b3be,
    sunColor: 0xdce9ff,
    sunIntensity: 3.25,
    hemiSky: 0xb1d4e6,
    hemiGround: 0x464e57,
    groundColor: 0x525a63,
    particleKind: 'neon',
    particleColor: 0x74f5dc,
    dangerLevel: 2,
    factionName: 'Mercenaires d’Apex',
    fastTravel: { x: 300, z: 64 },
  },
  port_aigue: {
    id: 'port_aigue',
    name: 'PORT-AIGUE',
    short: 'PORT-AIGUE',
    tagline: 'QUARTIER PORTUAIRE · QUAIS & DOCKS',
    description: 'Quais maritimes, entrepôts, façades côtières, grues portuaires et restos de quai.',
    accentHex: '#5cb5d9',
    fogColor: 0x7b99a3,
    fogDensity: 0.0029,
    skyTop: 0x2f5f82,
    skyHorizon: 0xc7d6d9,
    sunColor: 0xffd7a8,
    sunIntensity: 3.45,
    hemiSky: 0xc6e2eb,
    hemiGround: 0x485c61,
    groundColor: 0x5e696d,
    particleKind: 'spray',
    particleColor: 0xd5ecf2,
    dangerLevel: 1,
    factionName: 'Corsaires d’Aigue',
    fastTravel: { x: 180, z: 294 },
  },
  braise: {
    id: 'braise',
    name: 'BRAISE',
    short: 'BRAISE',
    tagline: 'QUARTIER EN FEU · ZONE EMBRASÉE',
    description: 'Sol basaltique strié de magma incandescent, forges thermiques, chantiers sinistrés et pluies de braises.',
    accentHex: '#ff6e3b',
    fogColor: 0x8a5b48,
    fogDensity: 0.0042,
    skyTop: 0x422a2a,
    skyHorizon: 0xd9844e,
    sunColor: 0xffa65c,
    sunIntensity: 3.85,
    hemiSky: 0xe8ab80,
    hemiGround: 0x592d1f,
    groundColor: 0x4a3832,
    particleKind: 'ember',
    particleColor: 0xff8c3a,
    dangerLevel: 3,
    factionName: 'Écumeurs de Braise',
    fastTravel: { x: -300, z: 184 },
  },
  foret_est: {
    id: 'foret_est',
    name: 'FORÊT D’ÉMERAUDE',
    short: 'FORÊT EST',
    tagline: 'GRAND PARC FORESTIER · FAUNE & BELVÉDÈRE',
    description: 'Vaste parc forestier visitable sur toute la façade Est : chênes, hêtres, fougères, ruisseau, ponts bois et faune sauvage.',
    accentHex: '#4ec978',
    fogColor: 0x7b9b7e,
    fogDensity: 0.0024,
    skyTop: 0x356d6e,
    skyHorizon: 0xc4dec0,
    sunColor: 0xffe9bf,
    sunIntensity: 3.55,
    hemiSky: 0xd2ebd5,
    hemiGround: 0x3f5a38,
    groundColor: 0x4d6b42,
    particleKind: 'firefly',
    particleColor: 0xd9ff85,
    dangerLevel: 0,
    factionName: 'Gardes Forestiers',
    fastTravel: { x: 540, z: 0 },
    isPerimeterBiome: true,
  },
  montagnes_ouest: {
    id: 'montagnes_ouest',
    name: 'MASSIF DES CIMES',
    short: 'MONTAGNES',
    tagline: 'SOMMETS ALPINS · LUGES & TÉLÉSIÈGE',
    description: 'Chaîne montagneuse enneigée à l’Ouest : télésiège vers le refuge à 44 m, 2 pistes de luge pilotables et lacs gelés.',
    accentHex: '#a8e2ff',
    fogColor: 0xbcd6e6,
    fogDensity: 0.0021,
    skyTop: 0x3e6f9e,
    skyHorizon: 0xeaf4fa,
    sunColor: 0xfff5e4,
    sunIntensity: 3.9,
    hemiSky: 0xe6f5ff,
    hemiGround: 0x8ea3b0,
    groundColor: 0xdcebf2,
    particleKind: 'snow',
    particleColor: 0xffffff,
    dangerLevel: 0,
    factionName: 'Alpinistes des Cimes',
    fastTravel: { x: -528, z: 0 },
    isPerimeterBiome: true,
  },
  lac_nord: {
    id: 'lac_nord',
    name: 'GRAND LAC BORÉAL',
    short: 'GRAND LAC',
    tagline: 'EAUX CRISTALLINES · PONTONS & POISSONS',
    description: 'Immense lac au Nord bordé d’une promenade et de 5 pontons en bois : barques pilotables, nage, bancs de poissons 3D et pêche.',
    accentHex: '#49c8f0',
    fogColor: 0x89aab8,
    fogDensity: 0.002,
    skyTop: 0x2c608c,
    skyHorizon: 0xd4e8ee,
    sunColor: 0xffe8c2,
    sunIntensity: 3.6,
    hemiSky: 0xd4eef7,
    hemiGround: 0x4b6a73,
    groundColor: 0x5c7c85,
    particleKind: 'spray',
    particleColor: 0xe0f8ff,
    dangerLevel: 0,
    factionName: 'Capitainerie Boréale',
    fastTravel: { x: 0, z: -514 },
    isPerimeterBiome: true,
  },
  zoo_sud: {
    id: 'zoo_sud',
    name: 'BIO-ZOO BLACKOWL',
    short: 'BIO-ZOO',
    tagline: 'PARC ZOOLOGIQUE · 6 BIOMES & VOLIÈRE',
    description: 'Grand parc zoologique au Sud : Savane, Banquise polaire vitrée, Canyon, Marais tropical, Volière visitable et Petit Train.',
    accentHex: '#f0b849',
    fogColor: 0x899e8b,
    fogDensity: 0.0021,
    skyTop: 0x386e96,
    skyHorizon: 0xdce3ca,
    sunColor: 0xffe4ad,
    sunIntensity: 3.65,
    hemiSky: 0xdbeee2,
    hemiGround: 0x5e6946,
    groundColor: 0x627c4f,
    particleKind: 'petal',
    particleColor: 0xffe396,
    dangerLevel: 0,
    factionName: 'Soigneurs du Bio-Zoo',
    fastTravel: { x: 0, z: 522 },
    isPerimeterBiome: true,
  },
};

/**
 * Détermine de façon exacte et sans zone morte à quel secteur appartient `(x, z)`.
 *  - À l'intérieur de la ville (`|x| <= 500 && |z| <= 500`) : disque Owl puis 5 secteurs de 72°.
 *  - À l'extérieur (`|x| > 500 || |z| > 500`) : 4 grands biomes cardinaux séparés par les diagonales |x| = |z|.
 */
export function districtAt(x: number, z: number): DistrictId {
  if (Math.abs(x) > CITY_HALF || Math.abs(z) > CITY_HALF) {
    if (z < -CITY_HALF && z <= -Math.abs(x)) return 'lac_nord';
    if (z > CITY_HALF && z >= Math.abs(x)) return 'zoo_sud';
    if (x > CITY_HALF && x >= Math.abs(z)) return 'foret_est';
    return 'montagnes_ouest';
  }
  const r = Math.hypot(x, z);
  if (r < OWL_RADIUS) return 'owl';
  const deg = (Math.atan2(z, x) * 180) / Math.PI; // -180..+180
  if (deg >= -162 && deg < -90) return 'sylva';
  if (deg >= -90 && deg < -18) return 'givremur';
  if (deg >= -18 && deg < 54) return 'apex_chantier';
  if (deg >= 54 && deg < 126) return 'port_aigue';
  return 'braise';
}

export interface BlendedAtmosphere {
  district: DistrictId;
  fogColor: [number, number, number];
  fogDensity: number;
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  sunColor: [number, number, number];
  sunIntensity: number;
  hemiSky: [number, number, number];
  hemiGround: [number, number, number];
  particleColor: number;
  particleKind: DistrictSpec['particleKind'];
}

function hexToRgb(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

function mix3(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function urbanAtmosphereAt(x: number, z: number): DistrictSpec {
  const cx = Math.max(-CITY_HALF, Math.min(CITY_HALF, x));
  const cz = Math.max(-CITY_HALF, Math.min(CITY_HALF, z));
  const r = Math.hypot(cx, cz);
  const outer = districtAt(
    cx === 0 && cz === 0 ? 200 : (cx / Math.max(1, r)) * 250,
    cx === 0 && cz === 0 ? 0 : (cz / Math.max(1, r)) * 250
  );
  const owl = DISTRICTS.owl;
  const target = DISTRICTS[outer];
  const blend = Math.max(0, Math.min(1, (r - (OWL_RADIUS - 22)) / 44));
  if (blend <= 0) return owl;
  if (blend >= 1) return target;
  const lerp = (a: number, b: number) => a + (b - a) * blend;
  const rgbToHex = (rgb: [number, number, number]) =>
    (Math.round(rgb[0] * 255) << 16) | (Math.round(rgb[1] * 255) << 8) | Math.round(rgb[2] * 255);
  return {
    ...target,
    fogColor: rgbToHex(mix3(hexToRgb(owl.fogColor), hexToRgb(target.fogColor), blend)),
    fogDensity: lerp(owl.fogDensity, target.fogDensity),
    skyTop: rgbToHex(mix3(hexToRgb(owl.skyTop), hexToRgb(target.skyTop), blend)),
    skyHorizon: rgbToHex(mix3(hexToRgb(owl.skyHorizon), hexToRgb(target.skyHorizon), blend)),
    sunColor: rgbToHex(mix3(hexToRgb(owl.sunColor), hexToRgb(target.sunColor), blend)),
    sunIntensity: lerp(owl.sunIntensity, target.sunIntensity),
    hemiSky: rgbToHex(mix3(hexToRgb(owl.hemiSky), hexToRgb(target.hemiSky), blend)),
    hemiGround: rgbToHex(mix3(hexToRgb(owl.hemiGround), hexToRgb(target.hemiGround), blend)),
  };
}

/**
 * Échantillonne une atmosphère lissée aux frontières entre Owl, les 5 quartiers urbains
 * et les 4 grands biomes périphériques (bande de transition douce de 60 m autour de ±500 m).
 */
export function sampleAtmosphere(x: number, z: number): BlendedAtmosphere {
  const dominant = districtAt(x, z);
  const spec = DISTRICTS[dominant];
  const maxCoord = Math.max(Math.abs(x), Math.abs(z));
  const cityBase = urbanAtmosphereAt(x, z);

  // Transition douce à la sortie de la ville (485 m -> 545 m)
  if (maxCoord <= CITY_HALF - 15) {
    return {
      district: dominant,
      fogColor: hexToRgb(cityBase.fogColor),
      fogDensity: cityBase.fogDensity,
      skyTop: hexToRgb(cityBase.skyTop),
      skyHorizon: hexToRgb(cityBase.skyHorizon),
      sunColor: hexToRgb(cityBase.sunColor),
      sunIntensity: cityBase.sunIntensity,
      hemiSky: hexToRgb(cityBase.hemiSky),
      hemiGround: hexToRgb(cityBase.hemiGround),
      particleColor: spec.particleColor,
      particleKind: spec.particleKind,
    };
  }

  const outerId: DistrictId = isPerimeterBiome(dominant)
    ? dominant
    : Math.abs(x) >= Math.abs(z)
      ? x >= 0
        ? 'foret_est'
        : 'montagnes_ouest'
      : z < 0
        ? 'lac_nord'
        : 'zoo_sud';
  const outer = DISTRICTS[outerId];
  const rawT = Math.max(0, Math.min(1, (maxCoord - (CITY_HALF - 15)) / 60));
  const blend = rawT * rawT * (3 - 2 * rawT);
  const lerp = (a: number, b: number) => a + (b - a) * blend;

  return {
    district: dominant,
    fogColor: mix3(hexToRgb(cityBase.fogColor), hexToRgb(outer.fogColor), blend),
    fogDensity: lerp(cityBase.fogDensity, outer.fogDensity),
    skyTop: mix3(hexToRgb(cityBase.skyTop), hexToRgb(outer.skyTop), blend),
    skyHorizon: mix3(hexToRgb(cityBase.skyHorizon), hexToRgb(outer.skyHorizon), blend),
    sunColor: mix3(hexToRgb(cityBase.sunColor), hexToRgb(outer.sunColor), blend),
    sunIntensity: lerp(cityBase.sunIntensity, outer.sunIntensity),
    hemiSky: mix3(hexToRgb(cityBase.hemiSky), hexToRgb(outer.hemiSky), blend),
    hemiGround: mix3(hexToRgb(cityBase.hemiGround), hexToRgb(outer.hemiGround), blend),
    particleColor: spec.particleColor,
    particleKind: spec.particleKind,
  };
}
