import type { BuildingArchetype, DistrictId } from '../types.ts';

/**
 * Règles pures des activités propres à chaque bâtiment (planque, serre, arcade,
 * belvédère, codex…). Le contrôleur BlackWorld applique ces résultats au joueur.
 */

export const ARCADE_ROUNDS = 5;
/** Pénalité appliquée à une manche ratée (faux départ ou tir trop tardif). */
export const ARCADE_MISS_MS = 1000;
/** Délai maximal pour tirer après le signal avant que la manche soit perdue. */
export const ARCADE_TIMEOUT_SEC = 1.5;

export const SAFEHOUSE_FIRST_STASH = 25;
export const SAFEHOUSE_STASH_CAP = 40;
/** Le coffre de la planque se remplit d'1 BW toutes les 12 s de jeu. */
export const SAFEHOUSE_SECONDS_PER_BW = 12;
export const SAFEHOUSE_MIN_STASH = 5;

export const CODEX_LORE: Record<DistrictId, string> = {
  owl: "Owl est né autour de l'ancienne tour de guet : la place centrale servait de marché neutre entre les six quartiers.",
  sylva: "Sylva a poussé sur une friche industrielle : ses canopées filtrent l'air de toute la métropole depuis vingt ans.",
  givremur: "Givremur abrite les chambres froides de Blackowl : les labos cryo y conservent les réserves de la cité.",
  braise: "Braise brûle depuis l'incendie des fonderies : les forgerons ont choisi de rester et de travailler dans la chaleur.",
  port_aigue: "Port-Aigue reçoit tout ce qui entre par la mer : les dockers connaissent chaque conteneur et chaque contrebandier.",
  apex_chantier: "Apex-Chantier est le pari de la ville sur l'avenir : des grues jour et nuit et des bureaux plus hauts chaque mois.",
  foret_est: "La Forêt d'Émeraude borde toute la façade Est : ses chênes centenaires, ses fougères et son ruisseau forment un sanctuaire naturel préservé.",
  montagnes_ouest: "Le Massif des Cimes domine l'Ouest jusqu'à 58 m d'altitude : ses pistes de luge et son télésiège attirent les amateurs de glisse.",
  lac_nord: "Le Grand Lac Boréal s'étend sur toute la côte Nord : eaux cristallines, pontons de bois, bancs de poissons et îles paisibles.",
  zoo_sud: "Le Bio-Zoo de Blackowl rassemble au Sud six biomes protégés, une volière dôme visitable et des espèces soignées toute l'année.",
};

export interface SupplyProfile {
  hp: number;
  armor: number;
  fullReserve: boolean;
  grenades: number;
  smokes: number;
  flashes: number;
  medkits: number;
  bw: number;
  xp: number;
  text: string;
}

const DEFAULT_SUPPLY: SupplyProfile = {
  hp: 0,
  armor: 50,
  fullReserve: true,
  grenades: 1,
  smokes: 1,
  flashes: 1,
  medkits: 0,
  bw: 35,
  xp: 60,
  text: 'Caisse tactique ouverte · +50 Armure, équipements & +35 BW.',
};

const SUPPLY_PROFILES: Partial<Record<BuildingArchetype, SupplyProfile>> = {
  greenhouse: {
    hp: 50,
    armor: 0,
    fullReserve: false,
    grenades: 0,
    smokes: 0,
    flashes: 0,
    medkits: 1,
    bw: 25,
    xp: 70,
    text: 'Récolte de la serre · +50 HP, +1 paquet de soins & +25 BW.',
  },
  cryo_lab: {
    hp: 0,
    armor: 75,
    fullReserve: false,
    grenades: 0,
    smokes: 0,
    flashes: 1,
    medkits: 0,
    bw: 35,
    xp: 60,
    text: 'Caisson cryo ouvert · +75 Armure, +1 flash & +35 BW.',
  },
  foundry_forge: {
    hp: 0,
    armor: 0,
    fullReserve: true,
    grenades: 2,
    smokes: 0,
    flashes: 0,
    medkits: 0,
    bw: 30,
    xp: 60,
    text: 'Établi de forge · munitions complètes, +2 grenades & +30 BW.',
  },
  warehouse: DEFAULT_SUPPLY,
  construction: {
    hp: 0,
    armor: 50,
    fullReserve: false,
    grenades: 0,
    smokes: 2,
    flashes: 0,
    medkits: 0,
    bw: 30,
    xp: 60,
    text: 'Conteneur de chantier · +50 Armure, +2 fumigènes & +30 BW.',
  },
};

export function supplyProfile(archetype: BuildingArchetype): SupplyProfile {
  return SUPPLY_PROFILES[archetype] ?? DEFAULT_SUPPLY;
}

/** BW disponibles dans le coffre d'une planque (null = jamais ouvert dans la session). */
export function safehouseStash(secondsSinceLastOpen: number | null): number {
  if (secondsSinceLastOpen === null) return SAFEHOUSE_FIRST_STASH;
  return Math.min(SAFEHOUSE_STASH_CAP, Math.floor(Math.max(0, secondsSinceLastOpen) / SAFEHOUSE_SECONDS_PER_BW));
}

/** Récompense BW du défi réflexes selon la moyenne des 5 manches. */
export function arcadeReward(averageMs: number): number {
  if (averageMs <= 350) return 40;
  if (averageMs <= 500) return 25;
  return 10;
}

/** Direction cardinale (N = −z, E = +x) d'un vecteur au sol. */
export function compassLabel(dx: number, dz: number): string {
  const labels = ['NORD', 'NORD-EST', 'EST', 'SUD-EST', 'SUD', 'SUD-OUEST', 'OUEST', 'NORD-OUEST'];
  const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  return labels[Math.round(bearing / 45) % 8];
}
