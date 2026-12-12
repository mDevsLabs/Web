import type { DistrictId } from '../types.ts';

export const CITY_SIZE = 1000;
export const CITY_HALF = CITY_SIZE / 2;
export const BLACKOWL_SIZE = 1700;
export const BLACKOWL_HALF = BLACKOWL_SIZE / 2;

/** Nombre exact de bâtiments visitables générés par `getBlackowlCity()` (verrouillé par test). */
export const BLACKOWL_ENTERABLE_COUNT = 113;

export interface DistrictSummary {
  id: DistrictId;
  name: string;
  accentHex: string;
}

export const DISTRICT_SUMMARIES: Readonly<Record<DistrictId, DistrictSummary>> = {
  owl: { id: 'owl', name: 'QUARTIER OWL', accentHex: '#d4b464' },
  sylva: { id: 'sylva', name: 'SYLVA', accentHex: '#7bc96f' },
  givremur: { id: 'givremur', name: 'GIVREMUR', accentHex: '#8cd8f5' },
  apex_chantier: { id: 'apex_chantier', name: 'APEX-CHANTIER', accentHex: '#46e8c8' },
  port_aigue: { id: 'port_aigue', name: 'PORT-AIGUE', accentHex: '#5cb5d9' },
  braise: { id: 'braise', name: 'BRAISE', accentHex: '#ff6e3b' },
  foret_est: { id: 'foret_est', name: 'FORÊT D’ÉMERAUDE', accentHex: '#4ec978' },
  montagnes_ouest: { id: 'montagnes_ouest', name: 'MASSIF DES CIMES', accentHex: '#a8e2ff' },
  lac_nord: { id: 'lac_nord', name: 'GRAND LAC BORÉAL', accentHex: '#49c8f0' },
  zoo_sud: { id: 'zoo_sud', name: 'BIO-ZOO BLACKOWL', accentHex: '#f0b849' },
};
