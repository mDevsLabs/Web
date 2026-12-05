/**
 * ============================================================================
 * CATALOGUE DES VÉHICULES PERSONNELS (VOITURES & MOTOS) & GARAGE
 * ============================================================================
 *
 * Source unique (zéro Three.js) des caractéristiques de conduite, apparences
 * et emplacements de garage (2 places) de la villa du joueur.
 */

import type { CarVariant } from './city-layout.ts';

export type PersonalVehicleCategory = 'car' | 'motorcycle';

export type PersonalVehicleModelId =
  | 'citadine'
  | 'sentinel_gt'
  | 'apex_coupe'
  | 'nomad_suv'
  | 'solaris_x'
  | 'touring_v6'
  | 'titan_pickup'
  | 'gt8_coupe'
  | 'moto_hornet'
  | 'moto_viper'
  | 'moto_lynx'
  | 'scooter_300'
  | 'moto_caferacer';

export interface PersonalVehicleSpec {
  id: PersonalVehicleModelId;
  shopItemId: string | null; // null = véhicule personnel offert dès le départ
  name: string;
  subtitle: string;
  category: PersonalVehicleCategory;
  baseVariant: CarVariant;
  price: number;
  defaultColor: number;
  defaultColorHex: string;
  speedMult: number;
  accelMult: number;
  healthMult: number;
  topSpeedKmh: number;
  handlingScore: number;
  description: string;
}

export const VEHICLE_COLOR_PALETTE: readonly { id: string; label: string; hex: string; color: number }[] = [
  { id: 'steel', label: 'Gris Titane', hex: '#7a8c99', color: 0x7a8c99 },
  { id: 'ruby', label: 'Rouge Rubis', hex: '#c93b32', color: 0xc93b32 },
  { id: 'sapphire', label: 'Bleu Saphir', hex: '#2b5f8c', color: 0x2b5f8c },
  { id: 'obsidian', label: 'Noir Carbone', hex: '#262b30', color: 0x262b30 },
  { id: 'pearl', label: 'Blanc Nacré', hex: '#e6eaed', color: 0xe6eaed },
  { id: 'emerald', label: 'Vert Émeraude', hex: '#3b7556', color: 0x3b7556 },
  { id: 'solaris', label: 'Or Solaris', hex: '#e6be4c', color: 0xe6be4c },
  { id: 'ember', label: 'Orange Braise', hex: '#de6b2b', color: 0xde6b2b },
];

export const PERSONAL_VEHICLES: readonly PersonalVehicleSpec[] = [
  {
    id: 'citadine',
    shopItemId: null,
    name: 'VELOCE CITADINE',
    subtitle: 'Voiture · Véhicule personnel inclus',
    category: 'car',
    baseVariant: 'sedan',
    price: 0,
    defaultColor: 0x7a8c99,
    defaultColorHex: '#7a8c99',
    speedMult: 1.02,
    accelMult: 1.05,
    healthMult: 1.0,
    topSpeedKmh: 100,
    handlingScore: 80,
    description: 'Votre voiture personnelle de série dans le quartier Owl : fiable, silencieuse et équilibrée.',
  },
  {
    id: 'sentinel_gt',
    shopItemId: 'vehicle-sentinel-gt',
    name: 'BERLINE SENTINEL GT',
    subtitle: 'Voiture · Berline Sportive',
    category: 'car',
    baseVariant: 'sedan',
    price: 520,
    defaultColor: 0x2b5f8c,
    defaultColorHex: '#2b5f8c',
    speedMult: 1.16,
    accelMult: 1.2,
    healthMult: 1.12,
    topSpeedKmh: 118,
    handlingScore: 88,
    description: 'Berline sportive nerveuse à tenue de route précise sur les boulevards d’Owl.',
  },
  {
    id: 'touring_v6',
    shopItemId: 'vehicle-touring-v6',
    name: 'BREAK TOURING V6',
    subtitle: 'Voiture · Break Familial GT',
    category: 'car',
    baseVariant: 'sedan',
    price: 640,
    defaultColor: 0x566470,
    defaultColorHex: '#566470',
    speedMult: 1.12,
    accelMult: 1.14,
    healthMult: 1.24,
    topSpeedKmh: 112,
    handlingScore: 86,
    description: 'Break statutaire, silencieux et stable avec grand volume de chargement.',
  },
  {
    id: 'apex_coupe',
    shopItemId: 'vehicle-apex-coupe',
    name: 'COUPÉ APEX RS',
    subtitle: 'Voiture · Coupé Grand Tourisme',
    category: 'car',
    baseVariant: 'sedan',
    price: 860,
    defaultColor: 0xc93b32,
    defaultColorHex: '#c93b32',
    speedMult: 1.28,
    accelMult: 1.32,
    healthMult: 1.05,
    topSpeedKmh: 130,
    handlingScore: 93,
    description: 'Coupé biplace nervuré équipé d’un aileron discret, conçu pour les sorties rapides.',
  },
  {
    id: 'nomad_suv',
    shopItemId: 'vehicle-nomad-suv',
    name: 'SUV NOMAD 4×4',
    subtitle: 'Voiture · Tout-Terrain Renforcé',
    category: 'car',
    baseVariant: 'suv',
    price: 720,
    defaultColor: 0x3b7556,
    defaultColorHex: '#3b7556',
    speedMult: 1.1,
    accelMult: 1.14,
    healthMult: 1.38,
    topSpeedKmh: 108,
    handlingScore: 78,
    description: 'Châssis haut renforcé et endurance maximale face aux chocs et collisions.',
  },
  {
    id: 'titan_pickup',
    shopItemId: 'vehicle-titan-pickup',
    name: 'PICK-UP TITAN 4×4',
    subtitle: 'Voiture · Utilitaire Double Cabine',
    category: 'car',
    baseVariant: 'suv',
    price: 820,
    defaultColor: 0x69725e,
    defaultColorHex: '#69725e',
    speedMult: 1.08,
    accelMult: 1.16,
    healthMult: 1.48,
    topSpeedKmh: 106,
    handlingScore: 79,
    description: 'Pick-up double cabine à benne renforcée et couple élevé sur tous revêtements.',
  },
  {
    id: 'gt8_coupe',
    shopItemId: 'vehicle-gt8-coupe',
    name: 'COUPÉ GT-8 PRESTIGE',
    subtitle: 'Voiture · Grand Tourisme V8',
    category: 'car',
    baseVariant: 'sedan',
    price: 1280,
    defaultColor: 0x2e4766,
    defaultColorHex: '#2e4766',
    speedMult: 1.36,
    accelMult: 1.4,
    healthMult: 1.16,
    topSpeedKmh: 140,
    handlingScore: 96,
    description: 'Grand tourisme V8 aux lignes fluides et freinage carbone-céramique.',
  },
  {
    id: 'solaris_x',
    shopItemId: 'vehicle-solaris-x',
    name: 'SUPERCAR SOLARIS X',
    subtitle: 'Voiture · Hypercar de Pointe',
    category: 'car',
    baseVariant: 'sedan',
    price: 1550,
    defaultColor: 0xe6be4c,
    defaultColorHex: '#e6be4c',
    speedMult: 1.44,
    accelMult: 1.48,
    healthMult: 1.18,
    topSpeedKmh: 150,
    handlingScore: 98,
    description: 'Vitesse de pointe exceptionnelle, châssis aérodynamique et reprises instantanées.',
  },
  {
    id: 'scooter_300',
    shopItemId: 'vehicle-scooter-300',
    name: 'SCOOTER URBAIN 300',
    subtitle: 'Deux-roues · Scooter GT',
    category: 'motorcycle',
    baseVariant: 'motorcycle',
    price: 320,
    defaultColor: 0x4e6f82,
    defaultColorHex: '#4e6f82',
    speedMult: 0.98,
    accelMult: 1.1,
    healthMult: 1.04,
    topSpeedKmh: 138,
    handlingScore: 95,
    description: 'Scooter GT maniable à coffre intégré, idéal pour les avenues d’Owl.',
  },
  {
    id: 'moto_hornet',
    shopItemId: 'vehicle-moto-hornet',
    name: 'MOTO HORNET 750',
    subtitle: 'Moto · Roadster Urbain',
    category: 'motorcycle',
    baseVariant: 'motorcycle',
    price: 380,
    defaultColor: 0x262b30,
    defaultColorHex: '#262b30',
    speedMult: 1.08,
    accelMult: 1.18,
    healthMult: 1.08,
    topSpeedKmh: 178,
    handlingScore: 92,
    description: 'Roadster agile et léger, idéal pour traverser les quartiers et stationner en un instant.',
  },
  {
    id: 'moto_caferacer',
    shopItemId: 'vehicle-moto-caferacer',
    name: 'MOTO CAFÉ-RACER 900',
    subtitle: 'Moto · Rétro-Moderne',
    category: 'motorcycle',
    baseVariant: 'motorcycle',
    price: 760,
    defaultColor: 0x7c4330,
    defaultColorHex: '#7c4330',
    speedMult: 1.16,
    accelMult: 1.24,
    healthMult: 1.14,
    topSpeedKmh: 192,
    handlingScore: 95,
    description: 'Bicylindre classique au réservoir galbé et guidon bracelet.',
  },
  {
    id: 'moto_viper',
    shopItemId: 'vehicle-moto-viper',
    name: 'MOTO VIPER-R 1000',
    subtitle: 'Moto · Superbike Carénée',
    category: 'motorcycle',
    baseVariant: 'motorcycle',
    price: 1050,
    defaultColor: 0xc93b32,
    defaultColorHex: '#c93b32',
    speedMult: 1.24,
    accelMult: 1.34,
    healthMult: 1.12,
    topSpeedKmh: 212,
    handlingScore: 99,
    description: 'Superbike profilée à inclinaison prononcée en courbe et accélérations fulgurantes.',
  },
  {
    id: 'moto_lynx',
    shopItemId: 'vehicle-moto-lynx',
    name: 'MOTO LYNX TRAIL',
    subtitle: 'Moto · Scrambler Tout-Chemin',
    category: 'motorcycle',
    baseVariant: 'motorcycle',
    price: 560,
    defaultColor: 0xde6b2b,
    defaultColorHex: '#de6b2b',
    speedMult: 1.04,
    accelMult: 1.14,
    healthMult: 1.32,
    topSpeedKmh: 168,
    handlingScore: 90,
    description: 'Moto scrambler polyvalente conçue pour les parcs, allées et routes accidentées.',
  },
];

export const DEFAULT_PERSONAL_VEHICLE: PersonalVehicleModelId = 'citadine';

export function personalVehicleById(id: string | null | undefined): PersonalVehicleSpec {
  return PERSONAL_VEHICLES.find((v) => v.id === id) ?? PERSONAL_VEHICLES[0];
}

export function isValidPersonalVehicleId(id: unknown): id is PersonalVehicleModelId {
  return typeof id === 'string' && PERSONAL_VEHICLES.some((v) => v.id === id);
}

/** Normalise la paire d'emplacements (strictement 2 places) selon la liste des véhicules possédés. */
export function normalizeGarageSlots(
  raw: unknown,
  ownedIds: readonly string[],
  fallbackPersonal: string = DEFAULT_PERSONAL_VEHICLE
): [string | null, string | null] {
  const owned = new Set(ownedIds);
  const validPersonal = owned.has(fallbackPersonal) ? fallbackPersonal : DEFAULT_PERSONAL_VEHICLE;
  if (!Array.isArray(raw)) {
    return [validPersonal, null];
  }
  const s0 = typeof raw[0] === 'string' && owned.has(raw[0]) ? raw[0] : null;
  const s1 = typeof raw[1] === 'string' && owned.has(raw[1]) ? raw[1] : null;
  if (!s0 && !s1) return [validPersonal, null];
  // Slot 0 vide mais slot 1 valide : on place le véhicule personnel par défaut
  // en tête (ou on décale) pour ne pas laisser un emplacement vide alors qu'un
  // véhicule valide est possédé.
  if (!s0 && s1) return s1 === validPersonal ? [validPersonal, null] : [validPersonal, s1];
  return [s0, s1];
}
